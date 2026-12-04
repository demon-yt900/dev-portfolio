import { NextRequest, NextResponse, type NextFetchEvent } from "next/server";
import { alertSecurityEvent, inspectHttpRequest } from "@/lib/security-alert";

function decodeHeader(value: string | null): string | undefined {
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function clientIp(request: NextRequest): string {
  const forwarded =
    request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Site-wide probe detection. Block scanner paths, attack payloads and write
 * methods that this site never uses, then alert Dev with the request details.
 * Normal pages, API calls and search crawlers pass straight through.
 */
export function middleware(request: NextRequest, event: NextFetchEvent) {
  const userAgent = request.headers.get("user-agent") || "";
  const inspection = inspectHttpRequest({
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    method: request.method,
    userAgent,
  });

  if (inspection.suspicious) {
    event.waitUntil(
      alertSecurityEvent({
        source: "http",
        category: inspection.category,
        action:
          inspection.category === "modification"
            ? "Blocked unauthorised write method"
            : "Blocked suspicious request",
        method: request.method,
        path: request.nextUrl.pathname,
        query: request.nextUrl.search.replace(/^\?/, "").slice(0, 600),
        ip: clientIp(request),
        country: request.headers.get("x-vercel-ip-country") || undefined,
        city: decodeHeader(request.headers.get("x-vercel-ip-city")),
        userAgent,
        platformHeader:
          request.headers.get("sec-ch-ua-platform")?.replace(/"/g, "") || undefined,
        referer: request.headers.get("referer") || undefined,
      })
    );

    // Pretend the path does not exist so scanners cannot fingerprint the site.
    return new NextResponse("Not Found", {
      status: 404,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "x-robots-tag": "noindex",
      },
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|sw.js).*)",
  ],
};
