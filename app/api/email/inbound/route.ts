import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  customerFromRecipient,
  extractReplyText,
  htmlToText,
  sendReplyViaGmail,
} from "@/lib/email-reply";

export const runtime = "nodejs";
export const maxDuration = 30;

type ReceivedEvent = {
  type?: string;
  data?: {
    email_id?: string;
    from?: string;
    to?: string[];
  };
};

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Verify a Resend (Svix) webhook signature without adding a dependency. */
function verifySvix(payload: string, headers: Headers, secret: string): boolean {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signature = headers.get("svix-signature");
  if (!id || !timestamp || !signature) return false;

  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds)) return false;
  if (Math.abs(Date.now() / 1000 - seconds) > 5 * 60) return false;

  const key = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  const expected = crypto
    .createHmac("sha256", Buffer.from(key, "base64"))
    .update(`${id}.${timestamp}.${payload}`)
    .digest("base64");

  return signature.split(" ").some((part) => {
    const [version, value] = part.split(",");
    return version === "v1" && value ? safeEqual(value, expected) : false;
  });
}

export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Webhook not configured." }, { status: 503 });
  }

  const payload = await request.text();
  if (!verifySvix(payload, request.headers, secret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }

  let event: ReceivedEvent;
  try {
    event = JSON.parse(payload) as ReceivedEvent;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  if (event.type !== "email.received" || !event.data?.email_id) {
    return NextResponse.json({ ok: true, ignored: "not a received email" });
  }

  const customer = (event.data.to ?? [])
    .map(customerFromRecipient)
    .find((value): value is string => Boolean(value));
  if (!customer) {
    return NextResponse.json({ ok: true, ignored: "no customer token" });
  }

  const allowed = (process.env.AI_INBOUND_ALLOWED_SENDERS || process.env.LEAD_NOTIFY_EMAIL || "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const from = String(event.data.from || "").toLowerCase();
  if (allowed.length && !allowed.some((address) => from.includes(address))) {
    console.warn("Inbound reply ignored: sender not allowed", from);
    return NextResponse.json({ ok: true, ignored: "sender not allowed" });
  }

  // Reading receiving emails needs a full-access key. A send-only key cannot
  // call the receiving API, so allow a dedicated read key to be configured.
  const apiKey = process.env.RESEND_READ_API_KEY || process.env.RESEND_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "Missing Resend key." }, { status: 503 });
  }

  const contentResponse = await fetch(
    `https://api.resend.com/emails/receiving/${encodeURIComponent(event.data.email_id)}`,
    {
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: "no-store",
    }
  );
  if (!contentResponse.ok) {
    console.error("Inbound email fetch failed:", contentResponse.status);
    return NextResponse.json({ error: "Could not read email." }, { status: 502 });
  }

  const email = (await contentResponse.json()) as {
    text?: string | null;
    html?: string | null;
  };
  const body = extractReplyText(email.text || htmlToText(email.html || ""));
  if (!body) {
    return NextResponse.json({ ok: true, ignored: "empty reply" });
  }

  const result = await sendReplyViaGmail({
    to: customer,
    subject: "Re: your project inquiry with Dev",
    text: body,
  });

  console.log("Inbound reply relay:", JSON.stringify({ to: customer, result }));
  return NextResponse.json({ ok: true, result });
}
