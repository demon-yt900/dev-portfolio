/**
 * Dev -> customer email relay.
 *
 * The lead email is sent with a Reply-To address on the Resend receiving domain
 * (for example `lead+<token>@abc123.resend.app`). When Dev replies, Resend sends
 * an `email.received` webhook to `/api/email/inbound`. This module decodes the
 * customer address from the token and sends Dev's reply through Gmail SMTP.
 *
 * Server-only. Never import from client components.
 */

import nodemailer from "nodemailer";

export type GmailSendResult = "sent" | "skipped" | "failed";

/** True when the reply relay has everything it needs. */
export function replyRelayConfigured(): boolean {
  return Boolean(
    process.env.GMAIL_USER &&
      process.env.GMAIL_APP_PASSWORD &&
      process.env.AI_INBOUND_ADDRESS
  );
}

/** Encode a customer email into a URL/email-safe token, or null if too long. */
export function encodeReplyToken(email: string): string | null {
  const normalized = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) return null;
  const token = Buffer.from(normalized, "utf8").toString("base64url");
  // RFC 5321: the local part may be at most 64 characters. The `lead+` prefix
  // takes 5, so keep the token at 58 or fewer.
  return token.length <= 58 ? token : null;
}

/** Decode a token produced by encodeReplyToken. */
export function decodeReplyToken(token: string): string | null {
  try {
    const email = Buffer.from(token, "base64url").toString("utf8").trim().toLowerCase();
    return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null;
  } catch {
    return null;
  }
}

/**
 * Build the Reply-To address for a lead email. Returns null when the relay is
 * not configured, so callers can fall back to the customer's own address.
 */
export function inboundReplyAddress(customerEmail?: string): string | null {
  const base = process.env.AI_INBOUND_ADDRESS;
  if (!base || !customerEmail) return null;
  const token = encodeReplyToken(customerEmail);
  if (!token) return null;
  const at = base.lastIndexOf("@");
  if (at < 1) return null;
  const localBase = base.slice(0, at).split("+")[0] || "lead";
  const domain = base.slice(at + 1);
  const local = `${localBase}+${token}`;
  if (local.length > 64) return null;
  return `${local}@${domain}`;
}

/** Extract the customer email from an inbound recipient address. */
export function customerFromRecipient(recipient: string): string | null {
  const base = process.env.AI_INBOUND_ADDRESS;
  if (!base) return null;
  const at = recipient.lastIndexOf("@");
  const baseAt = base.lastIndexOf("@");
  if (at < 1 || baseAt < 1) return null;
  if (recipient.slice(at + 1).toLowerCase() !== base.slice(baseAt + 1).toLowerCase()) {
    return null;
  }
  const local = recipient.slice(0, at);
  const plus = local.indexOf("+");
  if (plus < 0) return null;
  return decodeReplyToken(local.slice(plus + 1));
}

/**
 * Strip the quoted original message from an email reply so only Dev's new text
 * is forwarded to the customer.
 */
export function extractReplyText(text: string): string {
  if (!text) return "";
  const lines = text.split(/\r?\n/);
  const markers: RegExp[] = [
    /^On .+ wrote:$/i,
    /^On .+ at .+ wrote:$/i,
    /^-----Original Message-----$/i,
    /^_{5,}$/,
    /^From:\s/i,
    /^Sent:\s/i,
    /^Subject:\s/i,
  ];
  let cut = lines.length;
  for (let index = 0; index < lines.length; index += 1) {
    if (markers.some((marker) => marker.test(lines[index].trim()))) {
      cut = index;
      break;
    }
  }
  const kept = lines
    .slice(0, cut)
    .filter((line) => !line.trimStart().startsWith(">"));
  return kept.join("\n").trim();
}

/** Minimal HTML-to-text fallback for inbound emails without a text part. */
export function htmlToText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Send Dev's reply to the customer through Gmail SMTP. */
export async function sendReplyViaGmail(input: {
  to: string;
  subject: string;
  text: string;
}): Promise<GmailSendResult> {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) return "skipped";

  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass: pass.replace(/\s+/g, "") },
  });

  try {
    await transporter.sendMail({
      from: `Dev <${user}>`,
      to: input.to,
      subject: input.subject,
      text: input.text,
    });
    return "sent";
  } catch (error) {
    console.error(
      "Gmail reply failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return "failed";
  }
}
