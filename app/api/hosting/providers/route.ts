import { NextRequest, NextResponse } from "next/server";
import {
  guardHostingRequest,
  mapHostingError,
  readBoundedHostingJson,
} from "@/lib/hosting/api-guard";
import { getPhase5HostingRuntime } from "@/lib/hosting/runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await guardHostingRequest(request, {
    rateLimitKeyPrefix: "hosting-prov-list",
  });
  if (guard instanceof NextResponse) return guard;

  try {
    const { deploymentManager } = getPhase5HostingRuntime();
    const connections = await deploymentManager.listProvidersForUser(
      guard.user.sub
    );
    const availableProviders = deploymentManager.registry.listProviders();
    return NextResponse.json({ connections, availableProviders });
  } catch (err) {
    return mapHostingError(err);
  }
}

export async function POST(request: NextRequest) {
  const guard = await guardHostingRequest(request, {
    requireJson: true,
    rateLimitKeyPrefix: "hosting-prov-mutate",
    rateLimitMax: 20,
  });
  if (guard instanceof NextResponse) return guard;

  const parsed = await readBoundedHostingJson<{
    action?: unknown;
    providerId?: unknown;
    label?: unknown;
    token?: unknown;
    connectionId?: unknown;
  }>(request);
  if (!parsed.ok) return parsed.response;

  try {
    const { deploymentManager } = getPhase5HostingRuntime();
    const action = parsed.data.action;

    if (action === "disconnect" || action === "revoke") {
      const connectionId =
        typeof parsed.data.connectionId === "string"
          ? parsed.data.connectionId.trim()
          : "";
      if (!connectionId) {
        return NextResponse.json(
          { error: "Field 'connectionId' is required." },
          { status: 400 }
        );
      }
      const connection = await deploymentManager.disconnectProvider(
        guard.user.sub,
        connectionId,
        action === "revoke" ? "revoked" : "disconnected"
      );
      return NextResponse.json({ connection });
    }

    const providerId =
      typeof parsed.data.providerId === "string"
        ? parsed.data.providerId.trim()
        : "";
    const label =
      typeof parsed.data.label === "string" ? parsed.data.label.trim() : "";
    const token =
      typeof parsed.data.token === "string" ? parsed.data.token.trim() : "";

    if (providerId !== "vercel" && providerId !== "cloudflare") {
      return NextResponse.json(
        { error: "Provider must be 'vercel' or 'cloudflare'." },
        { status: 400 }
      );
    }
    if (!token || token.length < 8) {
      return NextResponse.json(
        { error: "A valid provider token (min 8 characters) is required." },
        { status: 400 }
      );
    }

    const connection = await deploymentManager.connectProvider({
      userId: guard.user.sub,
      providerId,
      label: label || `${providerId} account`,
      token,
    });
    return NextResponse.json({ connection }, { status: 201 });
  } catch (err) {
    return mapHostingError(err);
  }
}
