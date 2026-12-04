import { NextRequest, NextResponse } from "next/server";
import { fetchAllZohoLeads, hasZohoCredentials, updateZohoLead } from "@/lib/zoho";
import { formatSignals, parseSignals, sendMetaSignal, stagesFor, type Stage } from "@/lib/ads-signals";
import { istDate, readEnv } from "@/lib/env";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Only leads created in the last 90 days are sent (older clicks can't be matched by Google).
const MAX_AGE_DAYS = 90;

function isAuthorized(request: NextRequest): boolean {
  const secret = readEnv("CRON_SECRET");
  if (secret) return request.headers.get("authorization") === `Bearer ${secret}`;
  return (request.headers.get("user-agent") || "").startsWith("vercel-cron/");
}

/**
 * Daily: Zoho status changes → "Ads Signal Sent" stage dates → Meta Conversions API.
 * GET /api/cron/ads-signals (Vercel cron, Authorization: Bearer CRON_SECRET)
 */
export async function GET(request: NextRequest) {
  if (!isAuthorized(request)) return new NextResponse("Unauthorized", { status: 401 });
  if (!hasZohoCredentials()) return NextResponse.json({ ok: false, error: "Zoho not configured" });

  const today = istDate();
  const cutoff = Date.now() - MAX_AGE_DAYS * 86_400_000;
  const leads = await fetchAllZohoLeads([
    "Phone", "Mobile", "Zip_Code", "Lead_Status", "Description", "Skype_ID", "Annual_Revenue", "Created_Time",
  ]);

  const result = { checked: 0, newStages: 0, metaSent: 0, metaFailed: 0, errors: [] as string[] };
  for (const lead of leads) {
    if ((Date.parse(lead.Created_Time) || 0) < cutoff) continue;
    const want = stagesFor(lead.Lead_Status);
    if (!want.length) continue;
    result.checked++;
    const have = parseSignals(lead.Skype_ID);
    const fresh = want.filter((s) => !have[s]);
    if (!fresh.length) continue;

    const next = { ...have };
    for (const stage of fresh as Stage[]) {
      next[stage] = today;
      result.newStages++;
      const meta = await sendMetaSignal(lead, stage);
      if (meta.ok) result.metaSent++;
      else {
        result.metaFailed++;
        if (result.errors.length < 5 && meta.error) result.errors.push(meta.error);
      }
    }
    // Recorded even if Meta isn't set up yet, so Google still gets the stage and nothing repeats.
    await updateZohoLead(lead.id, { Skype_ID: formatSignals(next) });
  }
  console.log("[ads-signals]", JSON.stringify(result));
  return NextResponse.json({ ok: true, ...result });
}
