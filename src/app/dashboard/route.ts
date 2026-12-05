import { NextRequest, NextResponse } from "next/server";
import { fetchAllZohoLeads, hasZohoCredentials } from "@/lib/zoho";
import { readEnv } from "@/lib/env";
import { DASHBOARD_FIELDS, renderDashboard } from "@/lib/dashboard";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Owner dashboard: GET /dashboard  (Zoho Free has no dashboards, so this replaces them).
 * Standalone HTML (no site layout → no pixel/GTM/pop-ups). HTTP Basic auth:
 * any username, password = DASHBOARD_PASSWORD (Vercel env). Off (404) until it is set.
 * Reads Zoho live on every load. ?range=today|7d|30d|month|all or ?from=YYYY-MM-DD&to=YYYY-MM-DD
 */

function authorized(req: NextRequest, password: string): boolean {
  const h = req.headers.get("authorization") || "";
  if (!h.startsWith("Basic ")) return false;
  try {
    const decoded = Buffer.from(h.slice(6), "base64").toString("utf8");
    return decoded.slice(decoded.indexOf(":") + 1) === password;
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  const password = readEnv("DASHBOARD_PASSWORD");
  if (!password) return new NextResponse("Not found", { status: 404 });
  if (!authorized(req, password)) {
    return new NextResponse("Login required", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="Kailash Solar dashboard", charset="UTF-8"' },
    });
  }
  if (!hasZohoCredentials()) return new NextResponse("Zoho not configured", { status: 503 });

  const url = new URL(req.url);
  const all = await fetchAllZohoLeads(DASHBOARD_FIELDS);
  const html = renderDashboard(all, url);
  return new NextResponse(html, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
