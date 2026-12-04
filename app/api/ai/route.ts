import { after, NextRequest, NextResponse } from "next/server";
import {
  ASSISTANT_MODES,
  type AssistantMode,
} from "@/lib/assistant-config";
import {
  AUTH_COOKIE,
  googleAuthConfigured,
  quotaIdentity,
  resolveAuthUser,
} from "@/lib/auth";
import {
  buildGeminiBody,
  cleanMessages,
  extractGeminiText,
  friendlyProviderError,
  geminiConfigured,
  geminiFallbackModel,
  geminiHeaders,
  geminiModel,
  geminiStreamUrl,
  isBlockedBySafety,
  offTopicReply,
} from "@/lib/gemini";
import {
  consumeQuota,
  getQuota,
  quotaMessage,
  refundQuota,
  type QuotaResult,
  type QuotaSnapshot,
} from "@/lib/quota";
import {
  detectLead,
  leadDeliveryConfigured,
  notifyLead,
} from "@/lib/leads";
import { clientIp, isJsonRequest, isSameOrigin, isSecureRequest } from "@/lib/request-guard";
import { rateLimit } from "@/lib/rate-limit";
import { checkSecurity } from "@/lib/security-guard";
import { alertSecurityEvent } from "@/lib/security-alert";
import {
  resolveVisitor,
  VISITOR_COOKIE,
  visitorCookieOptions,
  type ResolvedVisitor,
} from "@/lib/visitor";

export const runtime = "nodejs";
export const maxDuration = 60;

const VALID_MODES = new Set<AssistantMode>(ASSISTANT_MODES.map((mode) => mode.id));
const MAX_BODY_BYTES = 96 * 1024;

/** Request metadata shared by security alerts. */
function metaFrom(request: NextRequest, ip: string) {
  const rawCity = request.headers.get("x-vercel-ip-city");
  let city: string | undefined;
  if (rawCity) {
    try {
      city = decodeURIComponent(rawCity);
    } catch {
      city = rawCity;
    }
  }
  return {
    ip,
    country: request.headers.get("x-vercel-ip-country") || undefined,
    city,
    userAgent: request.headers.get("user-agent") || undefined,
    platformHeader:
      request.headers.get("sec-ch-ua-platform")?.replace(/"/g, "") || undefined,
    referer: request.headers.get("referer") || undefined,
  };
}

function quotaHeaders(quota: QuotaSnapshot): Record<string, string> {
  return {
    "X-AI-Quota-Limit": String(quota.limit),
    "X-AI-Quota-Used": String(quota.used),
    "X-AI-Quota-Remaining": String(quota.remaining),
    "X-AI-Quota-Reset": String(quota.resetAt),
    "X-AI-Quota-Day": quota.dayKey,
    "X-AI-Quota-Timezone": quota.timezone,
  };
}

function withVisitor(response: NextResponse, visitor: ResolvedVisitor): NextResponse {
  response.cookies.set(VISITOR_COOKIE, visitor.cookieValue, visitorCookieOptions(visitor.secure));
  return response;
}

function quotaError(reason: "visitor" | "ip" | "global", quota: QuotaSnapshot): string {
  if (reason === "visitor") return quotaMessage(quota.limit);
  if (reason === "ip") {
    return "Too many questions from this network today. Please try again tomorrow.";
  }
  return "The assistant has reached today's request budget. Please try again tomorrow.";
}

function streamText(
  text: string,
  headers: Record<string, string>,
  visitor: ResolvedVisitor
): NextResponse {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
  return withVisitor(
    new NextResponse(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
        ...headers,
      },
    }),
    visitor
  );
}

export async function POST(request: NextRequest) {
  if (!geminiConfigured()) {
    return NextResponse.json(
      {
        error:
          "The portfolio assistant is not configured yet. Set GEMINI_API_KEY on the server to enable it.",
        code: "not_configured",
      },
      { status: 503 }
    );
  }

  const ip = clientIp(request);

  if (!isSameOrigin(request)) {
    after(async () => {
      await alertSecurityEvent({
        source: "ai",
        category: "csrf",
        action: "Blocked cross-site request",
        method: request.method,
        path: new URL(request.url).pathname,
        ...metaFrom(request, ip),
      });
    });
    return NextResponse.json({ error: "Cross-site requests are not allowed.", code: "forbidden" }, { status: 403 });
  }
  if (!isJsonRequest(request)) {
    return NextResponse.json({ error: "Send an application/json request.", code: "bad_request" }, { status: 415 });
  }
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Request body is too large.", code: "too_large" }, { status: 413 });
  }

  const authRequired = googleAuthConfigured();
  const [visitor, authUser, burstOutcome, rawOutcome] = await Promise.all([
    resolveVisitor(
      request.cookies.get(VISITOR_COOKIE)?.value,
      isSecureRequest(request)
    ),
    authRequired ? resolveAuthUser(request.cookies.get(AUTH_COOKIE)?.value) : Promise.resolve(null),
    rateLimit("ai-burst", ip, 10, 60)
      .then((result) => ({ ok: true as const, result }))
      .catch((error) => ({ ok: false as const, error })),
    request
      .text()
      .then((text) => ({ ok: true as const, text }))
      .catch(() => ({ ok: false as const, text: "" })),
  ]);

  if (authRequired && !authUser) {
    return withVisitor(
      NextResponse.json(
        {
          error: "Please sign in with Google to chat with the portfolio assistant.",
          code: "auth_required",
        },
        { status: 401 }
      ),
      visitor
    );
  }

  const subjectId = quotaIdentity(visitor.id, authUser);

  // A light burst guard sits in front of the daily quota. It does not consume
  // the daily quota; it only smooths obvious automated bursts.
  if (!burstOutcome.ok) {
    console.error(
      "AI rate limit store failed:",
      burstOutcome.error instanceof Error ? burstOutcome.error.message : burstOutcome.error
    );
    return withVisitor(
      NextResponse.json(
        { error: "The assistant is temporarily unavailable. Please try again shortly.", code: "store_error" },
        { status: 503 }
      ),
      visitor
    );
  }
  const burst = burstOutcome.result;
  if (!burst.allowed) {
    let current: QuotaResult | null = null;
    try {
      current = await getQuota(subjectId, ip);
    } catch {
      /* do not turn a 429 burst response into a 500 */
    }
    return withVisitor(
      NextResponse.json(
        {
          error: "Too many requests in a short time. Please wait a moment.",
          code: "rate_limited",
          ...(current ? { quota: current.quota } : {}),
        },
        {
          status: 429,
          headers: {
            ...(current ? quotaHeaders(current.quota) : {}),
            "Retry-After": String(burst.retryAfter),
          },
        }
      ),
      visitor
    );
  }

  let body: { mode?: unknown; messages?: unknown; prompt?: unknown };
  try {
    if (!rawOutcome.ok) throw new Error("Failed to read body");
    const raw = rawOutcome.text;
    if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
      return withVisitor(
        NextResponse.json({ error: "Request body is too large.", code: "too_large" }, { status: 413 }),
        visitor
      );
    }
    body = JSON.parse(raw) as typeof body;
  } catch {
    return withVisitor(
      NextResponse.json({ error: "Invalid JSON request.", code: "bad_request" }, { status: 400 }),
      visitor
    );
  }

  const mode = typeof body.mode === "string" && VALID_MODES.has(body.mode as AssistantMode)
    ? (body.mode as AssistantMode)
    : "chat";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 4000) : "";
  const messages = cleanMessages(body.messages);
  const lastUser = [...messages].reverse().find((message) => message.role === "user");
  const question = prompt || lastUser?.content || "";

  if (!question) {
    return withVisitor(
      NextResponse.json(
        { error: "Ask a question about Dev or this website.", code: "empty_question" },
        { status: 400 }
      ),
      visitor
    );
  }
  if (!messages.length && !prompt) {
    return withVisitor(
      NextResponse.json({ error: "Send at least one user message.", code: "empty_question" }, { status: 400 }),
      visitor
    );
  }

  // Reserve one question atomically before calling the provider. If the
  // provider fails before any content is produced, the reservation is refunded.
  let consumed: QuotaResult;
  try {
    consumed = await consumeQuota(subjectId, ip);
  } catch (error) {
    console.error("AI quota store failed:", error instanceof Error ? error.message : error);
    return withVisitor(
      NextResponse.json(
        { error: "The assistant is temporarily unavailable. Please try again shortly.", code: "store_error" },
        { status: 503 }
      ),
      visitor
    );
  }
  if (!consumed.allowed) {
    return withVisitor(
      NextResponse.json(
        {
          error: quotaError(consumed.reason || "visitor", consumed.quota),
          code: consumed.reason === "visitor" ? "quota_exhausted" : "limit_reached",
          quota: consumed.quota,
        },
        {
          status: 429,
          headers: {
            ...quotaHeaders(consumed.quota),
            "Retry-After": String(
              Math.max(1, Math.ceil((consumed.quota.resetAt - Date.now()) / 1000))
            ),
          },
        }
      ),
      visitor
    );
  }

  const quota = consumed.quota;

  // Block clear hacking, prompt-injection and secret-extraction attempts before
  // the model sees them. Logging is intentionally metadata-only (category, not
  // the visitor's text) and visible in the deployment's runtime logs.
  const security = checkSecurity({ messages, prompt });
  if (security.blocked) {
    console.warn(
      "AI security guard blocked request:",
      JSON.stringify({
        category: security.category,
        ip,
        visitor: visitor.id.slice(0, 12),
      })
    );
    after(async () => {
      await alertSecurityEvent({
        source: "ai",
        category: security.category,
        action: "Blocked before it reached the AI model",
        message: question,
        visitorId: visitor.id,
        timezone: quota.timezone,
        ...metaFrom(request, ip),
      });
    });
    return streamText(security.reply, quotaHeaders(quota), visitor);
  }

  // Obviously unrelated questions get a deterministic redirect without a
  // provider call. The visitor still spent one of their five questions because
  // they submitted a question and received an answer.
  const redirect = offTopicReply(question);
  if (redirect) {
    return streamText(redirect, quotaHeaders(quota), visitor);
  }

  let provider: Response | null = null;
  let lastStatus = 0;
  let lastDetail = "";
  const models = Array.from(new Set([geminiModel(), geminiFallbackModel()].filter(Boolean)));

  for (const model of models) {
    try {
      const attempt = await fetch(geminiStreamUrl(model), {
        method: "POST",
        headers: geminiHeaders(),
        body: JSON.stringify(buildGeminiBody({ mode, messages, prompt })),
        signal: AbortSignal.timeout(55_000),
        cache: "no-store",
      });
      if (attempt.ok && attempt.body) {
        provider = attempt;
        break;
      }
      lastStatus = attempt.status;
      lastDetail = await attempt.text().catch(() => "");
      console.error("Gemini provider error:", model, attempt.status, lastDetail.slice(0, 300));
      // Retry with the fallback only for capacity/unavailability responses.
      if (![404, 429, 500, 502, 503, 504].includes(attempt.status)) break;
    } catch (error) {
      lastStatus = 0;
      lastDetail = error instanceof Error ? error.message : "unknown network error";
      console.error("Gemini request failed:", model, lastDetail);
    }
  }

  if (!provider) {
    await refundQuota(subjectId, ip);
    const restored = await getQuota(subjectId, ip);
    const unreachable = lastStatus === 0;
    return withVisitor(
      NextResponse.json(
        {
          error: unreachable
            ? "Could not reach Gemini. Please try again shortly."
            : friendlyProviderError(lastStatus),
          code: unreachable ? "provider_unreachable" : "provider_error",
          quota: restored.quota,
        },
        { status: 502, headers: quotaHeaders(restored.quota) }
      ),
      visitor
    );
  }

  const providerResponse = provider;

  // When a visitor explicitly asks to forward their message to Dev, notify him
  // after the response is sent so streaming stays fast. Every explicit request
  // is forwarded — there is no per-day dedupe.
  const lead = detectLead({ messages, prompt });
  const shouldNotifyLead = lead.shouldNotify && leadDeliveryConfigured();
  if (shouldNotifyLead) {
    after(async () => {
      try {
        const result = await notifyLead({
          ...lead,
          visitorId: visitor.id,
          timezone: quota.timezone,
        });
        console.log("Lead notification:", JSON.stringify(result));
      } catch (error) {
        console.error(
          "Lead notification failed:",
          error instanceof Error ? error.message : "unknown error"
        );
      }
    });
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = providerResponse.body!.getReader();
      let buffer = "";
      let emitted = false;
      let blocked = false;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const payload = trimmed.slice(5).trim();
            if (!payload || payload === "[DONE]") continue;
            try {
              const json = JSON.parse(payload) as unknown;
              if (isBlockedBySafety(json)) blocked = true;
              const text = extractGeminiText(json);
              if (text) {
                emitted = true;
                controller.enqueue(encoder.encode(text));
              }
            } catch {
              // Ignore provider keep-alive or malformed chunks.
            }
          }
        }
        if (!emitted) {
          const fallback = blocked
            ? "I can't help with that request. Ask me about Dev's projects, skills, this website or how to get in touch."
            : "The assistant returned an empty response. Please try again.";
          controller.enqueue(encoder.encode(fallback));
        }
        controller.close();
      } catch (error) {
        console.error("Gemini stream failed:", error instanceof Error ? error.message : "unknown stream error");
        try {
          controller.error(error);
        } catch {
          /* already closed */
        }
      } finally {
        reader.releaseLock();
      }
    },
  });

  const next = new NextResponse(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
      ...quotaHeaders(quota),
    },
  });
  return withVisitor(next, visitor);
}

export async function GET() {
  return NextResponse.json({ error: "Method not allowed. Use POST." }, { status: 405 });
}
