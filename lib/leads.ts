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
import { inboundReplyAddress, replyRelayConfigured } from "./email-reply";

export type LeadContact = {
  email?: string;
  instagram?: string;
  telegram?: string;
  phone?: string;
};

export type LeadDetection = {
  /** True when the visitor explicitly asks to forward their message to Dev. */
  shouldNotify: boolean;
  /** Project/hiring intent, kept for context in the notification. */
  hasIntent: boolean;
  /** True when the visitor explicitly says "send this to Dev" or similar. */
  hasForwardRequest: boolean;
  hasContact: boolean;
  contact: LeadContact;
  /** Recent conversation turns, bounded for the notification body. */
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

/**
 * Explicit "forward this to Dev" requests. These always notify, even if the
 * visitor already triggered a notification earlier — the visitor asked for it.
 */
const FORWARD_INTENT = new RegExp(
  [
    // English: "send/forward this to Dev", "dm it to him"
    String.raw`\b(?:send|forward|pass|deliver|share|give|dm|message|email|mail)\s+(?:this|my|the|it|that|these|those)?\b[^.!?\n]{0,40}\b(?:to|for)\s+(?:dev|him)\b`,
    // English: "tell/inform/notify Dev"
    String.raw`\b(?:tell|inform|notify|contact|dm|message|email|mail)\s+(?:dev|him)\b`,
    // Hindi/Hinglish: "dev ko ... bhej/pahuncha/bol/send"
    String.raw`\bdev\s+ko\b[^.!?\n]{0,80}\b(?:bhej|bhejo|bhejdo|bhejde|bhejiye|bhejna|pahuncha|pahunchao|pahunchado|pahunchade|pahunchana|send|forward|share|dm|message|email|mail|bol|bolo|bolna|bolde|bata|batao|batado|batade|inform)\b`,
    // "use/usse/usko ... bhej/send/pahuncha"
    String.raw`\b(?:use|usse|usko|unhe|unko|ise|isko)\b[^.!?\n]{0,60}\b(?:bhej|bhejo|bhejdo|bhejde|send|forward|share|dm|message|email|mail|pahuncha|pahunchao|pahunchado)\b`,
    // "bhej do ... dev/use"
    String.raw`\b(?:bhej|bhejo|bhejdo|bhejde|send|forward|share|pahuncha|pahunchao|pahunchado)\b[^.!?\n]{0,60}\b(?:dev|use|usse|usko|unhe|unko|him)\b`,
    // "mera msg/message/chat ... dev"
    String.raw`\b(?:mera|meri|my)\s+(?:msg|message|messages|chat|conversation|details|baat|inquiry|enquiry)\b[^.!?\n]{0,60}\b(?:dev|him)\b`,
    // "dev ... mera msg"
    String.raw`\b(?:dev|him)\b[^.!?\n]{0,60}\b(?:mera|meri|my)\s+(?:msg|message|messages|chat|conversation|details|baat|inquiry|enquiry)\b`,
    // "dev ko dm/message/mail"
    String.raw`\bdev\s+ko\s+(?:dm|message|mail|email)\b`,
    // "ye/uska message dev tak pahuncha do"
    String.raw`\b(?:ye|yeh|uska|uski|uske|mera|meri)\b[^.!?\n]{0,40}\b(?:dev|him)\b[^.!?\n]{0,40}\b(?:bhej|bhejo|bhejdo|bhejde|pahuncha|pahunchao|send|forward|share)\b`,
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
  const messageList = input.messages ?? [];
  const userTurns = [
    ...messageList
      .filter((message) => message.role === "user")
      .map((message) => message.content),
    ...(input.prompt ? [input.prompt] : []),
  ];
  const all = userTurns.join("\n");
  const hasIntent = LEAD_INTENT.test(all);
  const hasForwardRequest = FORWARD_INTENT.test(all);
  const contact = extractContact(all);
  const hasContact = Boolean(contact.email || contact.instagram || contact.telegram || contact.phone);

  const conversation = [
    ...messageList.map(
      (message) => `${message.role === "user" ? "Visitor" : "Assistant"}: ${message.content}`
    ),
    ...(input.prompt ? [`Visitor: ${input.prompt}`] : []),
  ];

  return {
    shouldNotify: hasForwardRequest,
    hasIntent,
    hasForwardRequest,
    hasContact,
    contact,
    transcript: conversation.slice(-10).join("\n").slice(0, 3000),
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

const NAME_STOP_WORDS = new Set([
  "hae", "hai", "hoon", "hu", "hun", "is", "and", "mera", "meri", "mujhe",
  "email", "id", "budget", "app", "website", "se", "ko", "ka", "ki", "ke",
  "me", "main", "i", "a", "an", "the", "my", "name", "naam", "from", "at",
  "for", "with", "par", "pe", "bhi", "ek", "aap", "ap", "please", "sir",
  "madam", "ji", "ha", "han", "need", "want", "looking", "have", "would", "like",
]);

/** Best-effort name extraction from the visitor's own words. */
export function extractName(text: string): string | undefined {
  const match =
    text.match(
      /(?:mera|meri|my)\s+(?:name|naam)\s*(?:is|hae|hai)?\s*[:=-]?\s*([A-Za-z][A-Za-z.'-]*(?:\s+[A-Za-z][A-Za-z.'-]*){0,4})/i
    ) || text.match(/(?:this\s+is)\s+([A-Z][A-Za-z.'-]*(?:\s+[A-Z][A-Za-z.'-]*){0,3})/);
  if (!match) return undefined;

  const words: string[] = [];
  for (const word of match[1].split(/\s+/)) {
    if (NAME_STOP_WORDS.has(word.toLowerCase())) break;
    words.push(word);
    if (words.length === 3) break;
  }
  if (!words.length) return undefined;
  return words.join(" ").replace(/\b[a-z]/g, (character) => character.toUpperCase());
}

/** Best-effort budget extraction, normalising k/lakh into a rupee amount. */
export function extractBudget(text: string): string | undefined {
  const patterns: RegExp[] = [
    /(?:budget|bajat|bajet|bujat|₹|rs\.?|inr|rupees?)\s*(?:hae|hai|is|of|around|approx\.?|about|:|=)?\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakh|lac|lacs)?/i,
    /(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakh|lac|lacs)?\s*(?:rs|rupees|budget|₹|inr)/i,
    /(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakh|lac|lacs)\b/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    let amount = Number(match[1].replace(/,/g, ""));
    const unit = (match[2] || "").toLowerCase();
    if (!Number.isFinite(amount)) continue;
    if (unit === "k" || unit === "thousand") amount *= 1000;
    else if (unit === "lakh" || unit === "lac" || unit === "lacs") amount *= 100000;
    if (amount >= 100) return `₹${amount.toLocaleString("en-IN")}`;
  }
  return undefined;
}

const PROJECT_PATTERNS: Array<[RegExp, string]> = [
  [/\bweb\s*-?\s*app\b/i, "Web app"],
  [/\b(website|web\s*site|site)\b/i, "Website"],
  [/\b(mobile\s*app|android\s*app|ios\s*app)\b/i, "Mobile app"],
  [/\b(telegram|whatsapp|discord|instagram)\s*bot\b/i, "Bot"],
  [/\bbot\b/i, "Bot"],
  [/\blanding\s*page\b/i, "Landing page"],
  [/\b(game|gaming)\b/i, "Game"],
  [/\b(saas|software|dashboard|crm|erp)\b/i, "Software"],
  [/\b(logo|branding|design|ui\/ux)\b/i, "Design"],
  [/\bapp\b/i, "App"],
];

/** Best-effort project-type extraction from the visitor's own words. */
export function extractProject(text: string): string | undefined {
  for (const [pattern, label] of PROJECT_PATTERNS) {
    if (pattern.test(text)) return label;
  }
  return undefined;
}

function formatWhen(timezone: string): string {
  const now = new Date();
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: timezone,
    }).format(now);
  } catch {
    return now.toISOString();
  }
}

type LeadSummary = {
  name?: string;
  budget?: string;
  project?: string;
  when: string;
};

function summarize(input: LeadNotificationInput): LeadSummary {
  return {
    name: extractName(input.transcript),
    budget: extractBudget(input.transcript),
    project: extractProject(input.transcript),
    when: formatWhen(input.timezone),
  };
}

function buildSubject(summary: LeadSummary): string {
  const parts = ["New client lead"];
  if (summary.name) parts.push(`— ${summary.name}`);
  const meta = [summary.project, summary.budget].filter(Boolean).join(" · ");
  if (meta) parts.push(`(${meta})`);
  return parts.join(" ");
}

function detailRow(label: string, value: string): string {
  return `<tr><td style="padding:7px 0;width:110px;font-size:13px;color:#6b7280;vertical-align:top;">${escapeHtml(
    label
  )}</td><td style="padding:7px 0;font-size:14px;font-weight:600;color:#111827;vertical-align:top;">${escapeHtml(
    value
  )}</td></tr>`;
}

function buildMessage(input: LeadNotificationInput, summary: LeadSummary): string {
  const lines = [
    "Hello Dev,",
    "",
    "A visitor just shared a project inquiry on your portfolio.",
    "",
    "CLIENT DETAILS",
    `Name: ${summary.name || "Not shared"}`,
  ];
  if (input.contact.email) lines.push(`Email: ${input.contact.email}`);
  if (input.contact.phone) lines.push(`Phone: ${input.contact.phone}`);
  if (input.contact.instagram)
    lines.push(`Instagram: @${input.contact.instagram.replace(/^@/, "")}`);
  if (input.contact.telegram)
    lines.push(`Telegram: @${input.contact.telegram.replace(/^@/, "")}`);
  lines.push(`Budget: ${summary.budget || "Not shared"}`);
  lines.push(`Project: ${summary.project || "Not specified"}`);
  lines.push("", "CONVERSATION", input.transcript || "(empty)");
  if (input.contact.email) {
    lines.push(
      "",
      replyRelayConfigured()
        ? `Reply to this email and the assistant will forward your reply to ${input.contact.email}.`
        : `Reply to this email to answer the visitor directly at ${input.contact.email}.`
    );
  }
  lines.push(
    "",
    "VISIT",
    `Received: ${summary.when} (${input.timezone})`,
    `Visitor: ${input.visitorId.slice(0, 12)}`
  );
  return lines.join("\n");
}

function buildHtml(input: LeadNotificationInput, summary: LeadSummary): string {
  const rows: string[] = [detailRow("Name", summary.name || "Not shared")];
  if (input.contact.email) rows.push(detailRow("Email", input.contact.email));
  if (input.contact.phone) rows.push(detailRow("Phone", input.contact.phone));
  if (input.contact.instagram)
    rows.push(detailRow("Instagram", `@${input.contact.instagram.replace(/^@/, "")}`));
  if (input.contact.telegram)
    rows.push(detailRow("Telegram", `@${input.contact.telegram.replace(/^@/, "")}`));
  rows.push(detailRow("Budget", summary.budget || "Not shared"));
  rows.push(detailRow("Project", summary.project || "Not specified"));

  const replyHint = input.contact.email
    ? `<div style="margin-top:18px;padding:12px 14px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;font-size:13px;color:#1d4ed8;">${
        replyRelayConfigured()
          ? `Reply to this email and the assistant will forward your reply to ${escapeHtml(
              input.contact.email
            )}.`
          : `Reply to this email to answer the visitor directly at ${escapeHtml(
              input.contact.email
            )}.`
      }</div>`
    : "";

  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f3f4f6;">
  <div style="background:#f3f4f6;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
      <div style="background:#0f172a;padding:22px 26px;">
        <div style="color:#94a3b8;font-size:11px;letter-spacing:.12em;text-transform:uppercase;">Dev Portfolio</div>
        <div style="color:#ffffff;font-size:21px;font-weight:700;margin-top:6px;">New Client Inquiry</div>
      </div>
      <div style="padding:26px;">
        <p style="margin:0 0 6px;font-size:15px;">Hello Dev,</p>
        <p style="margin:0 0 22px;font-size:15px;line-height:1.55;color:#374151;">A visitor just shared a project inquiry on your portfolio.</p>
        <table style="width:100%;border-collapse:collapse;">${rows.join("")}</table>
        <div style="margin-top:24px;">
          <div style="font-size:11px;color:#6b7280;letter-spacing:.08em;text-transform:uppercase;margin-bottom:8px;">Conversation</div>
          <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:15px;font-size:13px;line-height:1.65;color:#374151;white-space:pre-wrap;">${escapeHtml(
            input.transcript || "(empty)"
          )}</div>
        </div>
        ${replyHint}
      </div>
      <div style="padding:16px 26px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">
        Received ${escapeHtml(summary.when)} · Visitor ${escapeHtml(input.visitorId.slice(0, 12))}
      </div>
    </div>
  </div>
</body></html>`;
}

async function sendEmail(
  input: LeadNotificationInput,
  text: string,
  summary: LeadSummary
): Promise<"sent" | "skipped" | "failed"> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return "skipped";

  const to = process.env.LEAD_NOTIFY_EMAIL || "devdeveloper349@gmail.com";
  const from = process.env.LEAD_FROM_EMAIL || "Dev Portfolio <onboarding@resend.dev>";
  const html = buildHtml(input, summary);
  const relayReplyTo = replyRelayConfigured()
    ? inboundReplyAddress(input.contact.email)
    : null;
  const replyTo = relayReplyTo || input.contact.email;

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
        // Prefer the AI relay address so Dev can reply to the assistant and have
        // it forward the message. Fall back to the customer's own address.
        ...(replyTo ? { reply_to: [replyTo] } : {}),
        subject: buildSubject(summary),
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
  const summary = summarize(input);
  const text = buildMessage(input, summary);
  const [email, whatsapp, instagram, webhook] = await Promise.all([
    sendEmail(input, text, summary),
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
