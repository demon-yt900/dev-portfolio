import { NextRequest, NextResponse } from "next/server";
import { ASSISTANT_MODES } from "@/lib/assistant-config";
import {
  AUTH_COOKIE,
  googleAuthConfigured,
  quotaIdentity,
  resolveAuthUser,
} from "@/lib/auth";
import { geminiConfigured, geminiModel, maxOutputTokens } from "@/lib/gemini";
import { poolHealthSummary, type PoolHealthSummary } from "@/lib/gemini-pool";
import { getQuota, quotaStoreInfo, type QuotaResult, type QuotaStoreInfo } from "@/lib/quota";
import { leadDeliveryConfigured } from "@/lib/leads";
import { clientIp, isSecureRequest } from "@/lib/request-guard";
import {
  resolveVisitor,
  VISITOR_COOKIE,
  visitorCookieOptions,
} from "@/lib/visitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const configured = geminiConfigured();
  const authRequired = googleAuthConfigured();
  const [visitor, authUser] = await Promise.all([
    resolveVisitor(
      request.cookies.get(VISITOR_COOKIE)?.value,
      isSecureRequest(request)
    ),
    authRequired ? resolveAuthUser(request.cookies.get(AUTH_COOKIE)?.value) : Promise.resolve(null),
  ]);
  const subjectId = quotaIdentity(visitor.id, authUser);

  let quota: QuotaResult | null = null;
  let storeInfo: QuotaStoreInfo | null = null;
  try {
    quota = await getQuota(subjectId, clientIp(request));
  } catch (error) {
    console.error("AI quota status failed:", error instanceof Error ? error.message : error);
  }
  try {
    storeInfo = quotaStoreInfo({}, Boolean(authUser));
  } catch (error) {
    console.error("AI quota configuration failed:", error instanceof Error ? error.message : error);
  }

  let pool: PoolHealthSummary | null = null;
  try {
    pool = await poolHealthSummary();
  } catch (error) {
    console.error("AI pool status failed:", error instanceof Error ? error.message : error);
  }

  const response = NextResponse.json({
    configured,
    authRequired,
    user: authUser
      ? {
          name: authUser.name,
          email: authUser.email,
          picture: authUser.picture ?? null,
        }
      : null,
    provider: configured ? "Google Gemini" : null,
    model: configured ? geminiModel() : null,
    modes: ASSISTANT_MODES,
    quota: quota?.quota ?? null,
    ipUsed: quota?.ipUsed ?? null,
    globalUsed: quota?.globalUsed ?? null,
    quotaStore: storeInfo?.store ?? null,
    quotaShared: storeInfo?.shared ?? false,
    quotaProvider: storeInfo?.provider ?? null,
    quotaWarning: storeInfo?.warning ?? null,
    pool: pool
      ? {
          configured: pool.configured,
          healthy: pool.healthy,
          poolEnabled: pool.poolEnabled,
          emergencyDisabled: pool.emergencyDisabled,
        }
      : null,
    limits: storeInfo
      ? {
          visitor: storeInfo.visitorLimit,
          ip: storeInfo.ipLimit,
          global: storeInfo.globalLimit,
        }
      : null,
    maxOutputTokens: maxOutputTokens(),
    leadCapture: leadDeliveryConfigured(),
    timezone: quota?.quota.timezone ?? process.env.AI_QUOTA_TIMEZONE ?? "Asia/Kolkata",
    note: configured
      ? `Gemini runs on the server. The API key never reaches the browser. Each visitor gets ${storeInfo?.visitorLimit ?? 50} questions per calendar day.`
      : "Set GEMINI_API_KEY in the deployment environment to enable the portfolio assistant. No answer is simulated without it.",
  });
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(VISITOR_COOKIE, visitor.cookieValue, visitorCookieOptions(visitor.secure));
  return response;
}
