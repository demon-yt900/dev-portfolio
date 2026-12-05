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
  buildContinueGeminiBody,
  buildGeminiBody,
  cleanMessages,
  extractGeminiText,
  extractGeminiUsage,
  friendlyProviderError,
  geminiConfigured,
  geminiFallbackModel,
  geminiHeaders,
  geminiModel,
  geminiStreamUrl,
  isBlockedBySafety,
  offTopicReply,
  redactSecrets,
} from "@/lib/gemini";
import {
  allPoolSecrets,
  checkGlobalBudget,
  classifyGeminiError,
  getRuntimePoolConfig,
  loadPoolKeys,
  markKeyFailure,
  markKeySuccess,
  recordGlobalUsage,
  safePoolLogError,
  selectEligibleKeys,
  type PoolKeyEntry,
} from "@/lib/gemini-pool";
import {
  acquireRequestLock,
  getIdempotencyRecord,
  releaseRequestLock,
  writeIdempotencyRecord,
} from "@/lib/idempotency";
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
  visitor: ResolvedVisitor,
  ndjson = false
): NextResponse {
  const payload = ndjson
    ? `${JSON.stringify({ type: "delta", text })}\n${JSON.stringify({ type: "done" })}\n`
    : text;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(payload));
      controller.close();
    },
  });
  return withVisitor(
    new NextResponse(stream, {
      headers: {
        "Content-Type": ndjson ? "application/x-ndjson; charset=utf-8" : "text/plain; charset=utf-8",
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

  let body: {
    mode?: unknown;
    messages?: unknown;
    prompt?: unknown;
    clientRequestId?: unknown;
    turnId?: unknown;
    attemptId?: unknown;
    continueFrom?: unknown;
    streamFormat?: unknown;
  };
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

  const ndjson = body.streamFormat === "ndjson";
  const clientRequestId =
    typeof body.clientRequestId === "string" && /^[0-9a-zA-Z_-]{8,80}$/.test(body.clientRequestId)
      ? body.clientRequestId
      : "";
  const turnId =
    typeof body.turnId === "string" && body.turnId.length <= 80 ? body.turnId : clientRequestId || "turn";
  const attemptId =
    typeof body.attemptId === "string" && body.attemptId.length <= 80 ? body.attemptId : "att_1";
  const continuePartial =
    body.continueFrom &&
    typeof body.continueFrom === "object" &&
    typeof (body.continueFrom as { partialText?: unknown }).partialText === "string"
      ? (body.continueFrom as { partialText: string }).partialText.slice(0, 12_000)
      : "";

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

  const poolKeys = loadPoolKeys();
  const secretsToRedact = allPoolSecrets(poolKeys);

  // Runtime emergency-disable & global token/cost budget checks (fail-closed if store fails).
  try {
    const runtimeCfg = await getRuntimePoolConfig({ keys: poolKeys });
    if (runtimeCfg.emergencyDisabled) {
      return withVisitor(
        NextResponse.json(
          { error: "The assistant is temporarily paused for maintenance.", code: "emergency_disabled" },
          { status: 503 }
        ),
        visitor
      );
    }
    const budget = await checkGlobalBudget({ keys: poolKeys });
    if (!budget.allowed) {
      return withVisitor(
        NextResponse.json(
          { error: "The assistant has reached today's global usage budget. Please try again tomorrow.", code: "global_budget_reached" },
          { status: 429 }
        ),
        visitor
      );
    }
  } catch (error) {
    console.error("AI runtime config/budget store failed:", error instanceof Error ? error.message : error);
    return withVisitor(
      NextResponse.json(
        { error: "The assistant is temporarily unavailable. Please try again shortly.", code: "store_error" },
        { status: 503 }
      ),
      visitor
    );
  }

  // Durable idempotency + fenced lock when clientRequestId is supplied.
  let ownerToken = "";
  if (clientRequestId) {
    try {
      const existing = await getIdempotencyRecord(subjectId, clientRequestId, { secretsToRedact });
      if (existing?.state === "completed" && existing.responseText) {
        const currentQuota = await getQuota(subjectId, ip).catch(() => null);
        return streamText(
          existing.responseText,
          {
            ...(currentQuota ? quotaHeaders(currentQuota.quota) : {}),
            "X-Idempotent-Replay": "true",
          },
          visitor,
          ndjson
        );
      }
      const lock = await acquireRequestLock(subjectId, clientRequestId, { secretsToRedact });
      if (!lock.acquired) {
        return withVisitor(
          NextResponse.json(
            { error: "This request is already in progress. Please wait a moment.", code: "request_in_progress" },
            { status: 409, headers: { "Retry-After": "2" } }
          ),
          visitor
        );
      }
      ownerToken = lock.ownerToken;
      await writeIdempotencyRecord(
        subjectId,
        clientRequestId,
        ownerToken,
        {
          state: "in_progress",
          turnId,
          attemptId,
          quotaConsumed: false,
          quotaRefunded: false,
          updatedAt: Date.now(),
        },
        { secretsToRedact }
      );
    } catch (error) {
      console.error("AI idempotency store failed:", error instanceof Error ? error.message : error);
      return withVisitor(
        NextResponse.json(
          { error: "The assistant is temporarily unavailable. Please try again shortly.", code: "store_error" },
          { status: 503 }
        ),
        visitor
      );
    }
  }

  const releaseLockSafely = async () => {
    if (clientRequestId && ownerToken) {
      await releaseRequestLock(subjectId, clientRequestId, ownerToken).catch(() => undefined);
    }
  };

  // Reserve one question atomically before calling the provider. If the
  // provider fails before any content is produced, the reservation is refunded
  // atomically once via the qguard key.
  let consumed: QuotaResult;
  try {
    consumed = await consumeQuota(subjectId, ip, {
      ...(clientRequestId ? { requestId: clientRequestId } : {}),
    });
  } catch (error) {
    await releaseLockSafely();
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
    await releaseLockSafely();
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
  // the model sees them.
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
    if (clientRequestId && ownerToken) {
      await writeIdempotencyRecord(
        subjectId,
        clientRequestId,
        ownerToken,
        {
          state: "completed",
          turnId,
          attemptId,
          quotaConsumed: true,
          quotaRefunded: false,
          responseText: security.reply,
          updatedAt: Date.now(),
        },
        { secretsToRedact }
      ).catch(() => undefined);
      await releaseLockSafely();
    }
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
    return streamText(security.reply, quotaHeaders(quota), visitor, ndjson);
  }

  // Obviously unrelated questions get a deterministic redirect without a
  // provider call.
  const redirect = offTopicReply(question);
  if (redirect) {
    if (clientRequestId && ownerToken) {
      await writeIdempotencyRecord(
        subjectId,
        clientRequestId,
        ownerToken,
        {
          state: "completed",
          turnId,
          attemptId,
          quotaConsumed: true,
          quotaRefunded: false,
          responseText: redirect,
          updatedAt: Date.now(),
        },
        { secretsToRedact }
      ).catch(() => undefined);
      await releaseLockSafely();
    }
    return streamText(redirect, quotaHeaders(quota), visitor, ndjson);
  }

  let eligibleKeys: PoolKeyEntry[] = [];
  try {
    eligibleKeys = await selectEligibleKeys({ keys: poolKeys });
  } catch (error) {
    await refundQuota(subjectId, ip, { ...(clientRequestId ? { requestId: clientRequestId } : {}) }).catch(() => undefined);
    await releaseLockSafely();
    console.error("AI key pool store failed:", error instanceof Error ? error.message : error);
    return withVisitor(
      NextResponse.json(
        { error: "The assistant is temporarily unavailable. Please try again shortly.", code: "store_error" },
        { status: 503 }
      ),
      visitor
    );
  }

  let provider: Response | null = null;
  let activeKey: PoolKeyEntry | null = null;
  let activeModel = geminiModel();
  let lastStatus = 0;
  const models = Array.from(new Set([geminiModel(), geminiFallbackModel()].filter(Boolean)));
  const requestBodyJson = JSON.stringify(
    continuePartial
      ? buildContinueGeminiBody({ mode, messages, partialText: continuePartial })
      : buildGeminiBody({ mode, messages, prompt })
  );

  const preStreamStart = Date.now();
  const maxKeyAttempts = Math.min(5, Math.max(1, eligibleKeys.length));

  for (let kIdx = 0; kIdx < maxKeyAttempts && !provider; kIdx += 1) {
    if (Date.now() - preStreamStart > 45_000) break;
    const keyEntry = eligibleKeys[kIdx];
    const modelsForKey = kIdx === maxKeyAttempts - 1 ? models : [models[0]];

    for (const model of modelsForKey) {
      try {
        const attempt = await fetch(geminiStreamUrl(model), {
          method: "POST",
          headers: geminiHeaders(keyEntry.apiKey),
          body: requestBodyJson,
          signal: AbortSignal.timeout(25_000),
          cache: "no-store",
        });
        if (attempt.ok && attempt.body) {
          provider = attempt;
          activeKey = keyEntry;
          activeModel = model;
          await markKeySuccess(keyEntry, { keys: poolKeys }).catch(() => undefined);
          break;
        }
        lastStatus = attempt.status;
        const errBody = await attempt.text().catch(() => "");
        safePoolLogError(`Gemini provider error (key=${keyEntry.id}, model=${model}, status=${attempt.status}):`, errBody, poolKeys);
        const errClass = classifyGeminiError(attempt.status, errBody, false);
        await markKeyFailure(keyEntry, errClass, { keys: poolKeys }).catch(() => undefined);
        if (errClass === "key_invalid" || errClass === "billing_disabled") {
          break; // Don't retry fallback model on the same invalid/billing-blocked key.
        }
      } catch (error) {
        lastStatus = 0;
        const msg = error instanceof Error ? error.message : "unknown network error";
        safePoolLogError(`Gemini request failed (key=${keyEntry.id}, model=${model}):`, msg, poolKeys);
        await markKeyFailure(keyEntry, "temp_failure", { keys: poolKeys }).catch(() => undefined);
      }
    }
  }

  if (!provider || !activeKey) {
    const refunded = await refundQuota(subjectId, ip, {
      ...(clientRequestId ? { requestId: clientRequestId } : {}),
    }).catch(() => false);
    if (clientRequestId && ownerToken) {
      await writeIdempotencyRecord(
        subjectId,
        clientRequestId,
        ownerToken,
        {
          state: "failed",
          turnId,
          attemptId,
          quotaConsumed: true,
          quotaRefunded: Boolean(refunded),
          error: lastStatus === 0 ? "provider_unreachable" : `http_${lastStatus}`,
          updatedAt: Date.now(),
        },
        { secretsToRedact }
      ).catch(() => undefined);
      await releaseLockSafely();
    }
    const restored = await getQuota(subjectId, ip).catch(() => null);
    const unreachable = lastStatus === 0;
    const msg =
      eligibleKeys.length === 0
        ? "All platform AI keys are temporarily busy. Your conversation is preserved — please retry shortly."
        : unreachable
        ? "Could not reach Gemini. Please try again shortly."
        : friendlyProviderError(lastStatus);
    return withVisitor(
      NextResponse.json(
        {
          error: redactSecrets(msg, secretsToRedact),
          code: unreachable ? "provider_unreachable" : "provider_error",
          ...(restored ? { quota: restored.quota } : {}),
        },
        {
          status: eligibleKeys.length === 0 ? 503 : 502,
          headers: restored ? quotaHeaders(restored.quota) : {},
        }
      ),
      visitor
    );
  }

  const providerResponse = provider;
  const usedModel = activeModel;

  // When a visitor explicitly asks to forward their message to Dev, notify him
  // after the response is sent so streaming stays fast.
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
  const enqueueChunk = (
    controller: ReadableStreamDefaultController<Uint8Array>,
    text: string
  ) => {
    const out = ndjson ? `${JSON.stringify({ type: "delta", text })}\n` : text;
    controller.enqueue(encoder.encode(out));
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = providerResponse.body!.getReader();
      let buffer = "";
      let emitted = false;
      let blocked = false;
      let accumulated = "";
      let lastPromptTokens = 0;
      let lastOutputTokens = 0;
      let streamFailed = false;
      let streamErrorMsg = "";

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
              const usage = extractGeminiUsage(json);
              if (usage) {
                lastPromptTokens = Math.max(lastPromptTokens, usage.promptTokens);
                lastOutputTokens = Math.max(lastOutputTokens, usage.outputTokens);
              }
              const text = extractGeminiText(json);
              if (text) {
                emitted = true;
                accumulated += text;
                enqueueChunk(controller, text);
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
          accumulated = fallback;
          enqueueChunk(controller, fallback);
        }
        if (ndjson) {
          controller.enqueue(encoder.encode(`${JSON.stringify({ type: "done" })}\n`));
        }
        controller.close();
      } catch (error) {
        streamFailed = true;
        streamErrorMsg = redactSecrets(
          error instanceof Error ? error.message : "Stream interrupted.",
          secretsToRedact
        );
        console.error("Gemini stream failed:", streamErrorMsg);
        if (ndjson) {
          try {
            controller.enqueue(
              encoder.encode(
                `${JSON.stringify({
                  type: "partial_error",
                  error: "Connection interrupted during generation. Use Continue or Retry.",
                  retryable: true,
                })}\n`
              )
            );
            controller.close();
          } catch {
            /* already closed */
          }
        } else {
          try {
            controller.error(error);
          } catch {
            /* already closed */
          }
        }
      } finally {
        reader.releaseLock();
        if (lastPromptTokens > 0 || lastOutputTokens > 0) {
          await recordGlobalUsage(usedModel, lastPromptTokens, lastOutputTokens, {
            keys: poolKeys,
          }).catch(() => undefined);
        }
        if (clientRequestId && ownerToken) {
          await writeIdempotencyRecord(
            subjectId,
            clientRequestId,
            ownerToken,
            {
              state: streamFailed ? "partial" : "completed",
              turnId,
              attemptId,
              quotaConsumed: true,
              quotaRefunded: false,
              responseText: accumulated,
              ...(streamFailed ? { error: streamErrorMsg } : {}),
              updatedAt: Date.now(),
            },
            { secretsToRedact }
          ).catch(() => undefined);
          await releaseLockSafely();
        }
      }
    },
  });

  const next = new NextResponse(stream, {
    status: 200,
    headers: {
      "Content-Type": ndjson ? "application/x-ndjson; charset=utf-8" : "text/plain; charset=utf-8",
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
