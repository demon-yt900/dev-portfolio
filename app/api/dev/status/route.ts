import { NextResponse } from "next/server";
import { isDevEngineEnabled } from "@/lib/dev-engine/feature-flag";
import { listProviderCapabilities } from "@/lib/dev-engine/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!isDevEngineEnabled()) {
    return NextResponse.json(
      {
        enabled: false,
        error: "Development Engine is currently disabled.",
      },
      { status: 403 }
    );
  }

  return NextResponse.json({
    enabled: true,
    providers: listProviderCapabilities(),
  });
}
