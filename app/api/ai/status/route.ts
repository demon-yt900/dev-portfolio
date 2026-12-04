import { NextRequest, NextResponse } from "next/server";
import { ASSISTANT_MODES } from "@/lib/assistant-config";
import { geminiConfigured, geminiModel, maxOutputTokens } from "@/lib/gemini";
import { getQuota, resolveConfig, type QuotaResult } from "@/lib/quota";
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
  const visitor = await resolveVisitor(
    request.cookies.get(VISITOR_COOKIE)?.value,
    isSecureRequest(request)
  );

  let quota: QuotaResult | null = null;
  try {
    quota = await getQuota(visitor.id, clientIp(request));
  } catch (error) {
    console.error("AI quota status failed:", error instanceof Error ? error.message : error);
  }

  const response = NextResponse.json({
    configured,
    provider: configured ? "Google Gemini" : null,
    model: configured ? geminiModel() : null,
    modes: ASSISTANT_MODES,
    quota: quota?.quota ?? null,
    ipUsed: quota?.ipUsed ?? null,
    globalUsed: quota?.globalUsed ?? null,
    maxOutputTokens: maxOutputTokens(),
    leadCapture: leadDeliveryConfigured(),
    timezone: quota?.quota.timezone ?? process.env.AI_QUOTA_TIMEZONE ?? "Asia/Kolkata",
    note: configured
      ? `Gemini runs on the server. The API key never reaches the browser. Each visitor gets ${resolveConfig().visitorLimit} questions per calendar day.`
      : "Set GEMINI_API_KEY in the deployment environment to enable the portfolio assistant. No answer is simulated without it.",
  });
  response.headers.set("Cache-Control", "no-store");
  response.cookies.set(VISITOR_COOKIE, visitor.cookieValue, visitorCookieOptions(visitor.secure));
  return response;
}
