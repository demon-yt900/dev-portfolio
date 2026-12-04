/**
 * Project-inquiry lead capture for the portfolio assistant.
 *
 * Server-only. The assistant never sends messages directly; this module turns a
 * detected hiring/project conversation into a notification for Dev. Email uses
 * Resend when configured. Instagram uses the Meta Graph API only when a valid
 * business token and recipient id are present. A generic webhook is also
 * supported for teams that prefer Zapier/Make.
 */

import type { ChatMessage } from "./gemini";

export const LEAD_COOKIE = "dev_lead_sent";
export const LEAD_COOKIE_MAX_AGE = 60 * 60 * 24;

export type LeadContact = {
  email?: string;
  instagram?: string;
  telegram?: string;
  phone?: string;
};

export type LeadDetection = {
  /** True when the visitor both shows project intent and provides a contact. */
  shouldNotify: boolean;
  hasIntent: boolean;
  hasContact: boolean;
  contact: LeadContact;
  /** Recent visitor turns only, bounded for the notification body. */
  transcript: string;
};

const LEAD_INTENT = new RegExp(
  [
    // "new client", "naya client aaya"
    String.raw`\b(?:new|naya|nayi|naye)\s+client\b`,
    String.raw`\bclient\s+(?:aaya|aaye|aayi|hai|hain|chahiye)\b`,
    // "I want/need a website", "mujhe ek app banwani hai"
    String.raw`\b(?:i\s+(?:want|need|have)|mujhe|hame|hamko|mera|meri|hamara)\b[^.!?\n]{0,70}\b(?:website|web\s*app|app|bot|software|project|landing\s*page|design|development|game)\b`,
    // "website banwani hai", "app banana hai"
    String.raw`\b(?:website|web\s*app|app|bot|software|project|landing\s*page|design|game)\b[^.!?\n]{0,50}\b(?:banwana|banana|banwani|banani|karwana|karwani|chahiye|chaiye|banwa)\b`,
    // "Can Dev build me a bot?", "build me an app"
    String.raw`\b(?:can|could|would|kya)\s+(?:dev|you|aap)\b[^.!?\n]{0,40}\b(?:build|make|create|develop|bana)\b`,
    String.raw`\b(?:build|make|create|develop)\s+(?:me|for\s+me|mere\s+liye)\b`,
    // hiring / freelance / quote / pricing
    String.raw`\b(?:hire|hiring|freelance|freelancer|collab(?:oration)?)\b`,
    String.raw`\b(?:quote|quotation|pricing|price|cost|budget)\b[^.!?\n]{0,40}\b(?:for|of|project|website|app|bot|work)\b`,
    String.raw`\b(?:website|app|bot|project)\b[^.!?\n]{0,40}\b(?:quote|quotation|pricing|price|cost|budget)\b`,
    // explicit "tell Dev" requests
    String.raw`\b(?:tell|inform|notify|contact|message|dm|email)\s+(?:dev|him)\b`,
    String.raw`\bdev\s+ko\s+(?:bol|bata|batao|inform|email|dm|contact|message|jankari)\b`,
    String.raw`\bproject\s+(?:discuss|baat)\b`,
  ].join("|"),
  "i"
);

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const INSTAGRAM_PATTERN =
  /(?:instagram|insta|ig)[^@\n]{0,20}@([a-z0-9._]{2,30})\b|(?:^|[\s(])@([a-z0-9._]{2,30})\b/i;
const AT_HANDLE_PATTERN = /(?:^|[\s(])@([a-z0-9._]{2,30})\b/i;
const TELEGRAM_PATTERN =
  /(?:telegram|tg)[^@\n]{0,20}@([a-z0-9_]{3,32})\b|t\.me\/([a-z0-9_]{3,32})/i;
const PHONE_PATTERN = /(?:\+?\d[\d\s\-()]{7,}\d)/;

export function extractContact(text: string): LeadContact {
  const email = text.match(EMAIL_PATTERN)?.[0];
  const instagramMatch = text.match(INSTAGRAM_PATTERN);
  const handleMatch = text.match(AT_HANDLE_PATTERN);
  const instagram = instagramMatch?.[1] || instagramMatch?.[2] || handleMatch?.[1];
  const telegramMatch = text.match(TELEGRAM_PATTERN);
  const telegram = telegramMatch?.[1] || telegramMatch?.[2];
  const phone = text.match(PHONE_PATTERN)?.[0]?.trim();
  return { email, instagram, telegram, phone };
}

export function detectLead(input: { messages?: ChatMessage[]; prompt?: string }): LeadDetection {
  const userTurns = [
    ...(input.messages ?? [])
      .filter((message) => message.role === "user")
      .map((message) => message.content),
    ...(input.prompt ? [input.prompt] : []),
  ];
  const all = userTurns.join("\n");
  const hasIntent = LEAD_INTENT.test(all);
  const contact = extractContact(all);
  const hasContact = Boolean(contact.email || contact.instagram || contact.telegram || contact.phone);
  return {
    shouldNotify: hasIntent && hasContact,
    hasIntent,
    hasContact,
    contact,
    transcript: userTurns.slice(-8).join("\n---\n").slice(0, 3000),
  };
}

export type LeadNotificationInput = LeadDetection & {
  visitorId: string;
  timezone: string;
};

export type LeadNotifyResult = {
  email: "sent" | "skipped" | "failed";
  whatsapp: "sent" | "skipped" | "failed";
  instagram: "sent" | "skipped" | "failed";
  webhook: "sent" | "skipped" | "failed";
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function contactLines(contact: LeadContact): string[] {
  const lines: string[] = [];
  if (contact.email) lines.push(`Email: ${contact.email}`);
  if (contact.instagram) lines.push(`Instagram: @${contact.instagram.replace(/^@/, "")}`);
  if (contact.telegram) lines.push(`Telegram: @${contact.telegram.replace(/^@/, "")}`);
  if (contact.phone) lines.push(`Phone: ${contact.phone}`);
  return lines;
}

function buildMessage(input: LeadNotificationInput): string {
  const contacted = contactLines(input.contact);
  const lines = [
    "New project inquiry from the portfolio assistant.",
    "",
    ...(contacted.length ? contacted : ["Contact: not provided"]),
    "",
    "Visitor conversation:",
    input.transcript || "(empty)",
    "",
    `Visitor id: ${input.visitorId.slice(0, 12)}`,
    `Received: ${new Date().toISOString()} (${input.timezone})`,
  ];
  return lines.join("\n");
}

async function sendEmail(input: LeadNotificationInput, text: string): Promise<"sent" | "skipped" | "failed"> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return "skipped";

  const to = process.env.LEAD_NOTIFY_EMAIL || "devdeveloper349@gmail.com";
  const from = process.env.LEAD_FROM_EMAIL || "Dev Portfolio <onboarding@resend.dev>";
  const contact = contactLines(input.contact).join("<br>") || "Contact not provided";
  const html = `
    <h2>New project inquiry</h2>
    <p><strong>Contact</strong><br>${contact}</p>
    <p><strong>Conversation</strong></p>
    <pre style="white-space:pre-wrap;font-family:ui-monospace,monospace;background:#f6f6f6;padding:12px;border-radius:8px">${escapeHtml(
      input.transcript || "(empty)"
    )}</pre>
    <p style="color:#666;font-size:12px">Visitor ${escapeHtml(
      input.visitorId.slice(0, 12)
    )} · ${escapeHtml(input.timezone)} · ${new Date().toISOString()}</p>
  `;

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: "New client inquiry via Dev's portfolio AI",
        text,
        html,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      console.error("Lead email failed:", response.status, (await response.text()).slice(0, 200));
      return "failed";
    }
    return "sent";
  } catch (error) {
    console.error("Lead email failed:", error instanceof Error ? error.message : "unknown error");
    return "failed";
  }
}

async function sendWhatsApp(input: LeadNotificationInput, text: string): Promise<"sent" | "skipped" | "failed"> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const to = process.env.WHATSAPP_TO;
  if (!token || !phoneNumberId || !to) return "skipped";

  // WhatsApp only allows free-form text inside a 24-hour service window. When a
  // template name is configured we always use it so notifications still arrive
  // days later. Template body parameters cannot contain newlines or long runs
  // of spaces, so collapse the message to a single line first.
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME;
  const templateLang = process.env.WHATSAPP_TEMPLATE_LANG || "en";
  const parameterText = text
    .replace(/\r?\n/g, " • ")
    .replace(/[ \t]{2,}/g, " ")
    .trim()
    .slice(0, 1000);

  const body = templateName
    ? {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "template",
        template: {
          name: templateName,
          language: { code: templateLang },
          components: [
            { type: "body", parameters: [{ type: "text", text: parameterText }] },
          ],
        },
      }
    : {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { preview_url: false, body: text.slice(0, 4000) },
      };

  try {
    const response = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12_000),
      }
    );
    if (!response.ok) {
      console.error("Lead WhatsApp failed:", response.status, (await response.text()).slice(0, 300));
      return "failed";
    }
    return "sent";
  } catch (error) {
    console.error("Lead WhatsApp failed:", error instanceof Error ? error.message : "unknown error");
    return "failed";
  }
}

async function sendInstagram(input: LeadNotificationInput, text: string): Promise<"sent" | "skipped" | "failed"> {
  const token = process.env.INSTAGRAM_ACCESS_TOKEN;
  const accountId = process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID;
  const recipientId = process.env.INSTAGRAM_RECIPIENT_ID;
  if (!token || !accountId || !recipientId) return "skipped";

  try {
    const response = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(accountId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          recipient: { id: recipientId },
          message: { text: text.slice(0, 950) },
        }),
        signal: AbortSignal.timeout(12_000),
      }
    );
    if (!response.ok) {
      console.error("Lead Instagram failed:", response.status, (await response.text()).slice(0, 200));
      return "failed";
    }
    return "sent";
  } catch (error) {
    console.error("Lead Instagram failed:", error instanceof Error ? error.message : "unknown error");
    return "failed";
  }
}

async function sendWebhook(input: LeadNotificationInput, text: string): Promise<"sent" | "skipped" | "failed"> {
  const url = process.env.LEAD_WEBHOOK_URL;
  if (!url) return "skipped";
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "portfolio_lead",
        contact: input.contact,
        transcript: input.transcript,
        visitorId: input.visitorId.slice(0, 12),
        text,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      console.error("Lead webhook failed:", response.status);
      return "failed";
    }
    return "sent";
  } catch (error) {
    console.error("Lead webhook failed:", error instanceof Error ? error.message : "unknown error");
    return "failed";
  }
}

export async function notifyLead(input: LeadNotificationInput): Promise<LeadNotifyResult> {
  const text = buildMessage(input);
  const [email, whatsapp, instagram, webhook] = await Promise.all([
    sendEmail(input, text),
    sendWhatsApp(input, text),
    sendInstagram(input, text),
    sendWebhook(input, text),
  ]);
  return { email, whatsapp, instagram, webhook };
}

/** True when at least one delivery channel has credentials configured. */
export function leadDeliveryConfigured(): boolean {
  return Boolean(
    process.env.RESEND_API_KEY ||
      process.env.LEAD_WEBHOOK_URL ||
      (process.env.WHATSAPP_ACCESS_TOKEN &&
        process.env.WHATSAPP_PHONE_NUMBER_ID &&
        process.env.WHATSAPP_TO) ||
      (process.env.INSTAGRAM_ACCESS_TOKEN &&
        process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID &&
        process.env.INSTAGRAM_RECIPIENT_ID)
  );
}
