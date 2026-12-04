import { NextRequest, NextResponse } from "next/server";
import { fetchAllZohoLeads, hasZohoCredentials } from "@/lib/zoho";
import { googleConversionsCsv } from "@/lib/ads-signals";
import { readEnv } from "@/lib/env";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * CSV for Google Ads "Uploads → Schedule → HTTPS". Google downloads it daily and imports
 * Qualified / Site visit done / Won conversions for clicks that have a GCLID.
 * Protected with HTTP Basic auth: username "google", password = ADS_EXPORT_KEY.
 */
export async function GET(request: NextRequest) {
  const key = readEnv("ADS_EXPORT_KEY");
  const expected = key ? "Basic " + Buffer.from(`google:${key}`).toString("base64") : "";
  if (!key || request.headers.get("authorization") !== expected) {
    return new NextResponse("Unauthorized", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="ads"' } });
  }
  if (!hasZohoCredentials()) return new NextResponse("Zoho not configured", { status: 503 });
  const leads = await fetchAllZohoLeads(["Description", "Skype_ID", "Annual_Revenue"]);
  return new NextResponse(googleConversionsCsv(leads), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "no-store" },
  });
}
