import { NextRequest, NextResponse } from "next/server";
import { readEnv } from "@/lib/env";
import { notUpdated, sendTeamCheckEmail, sendTeamRequestEmail, waitingForTeam } from "@/lib/team-check";
import { techAlert } from "@/lib/tech-alert";
import { fetchAllZohoLeads, hasZohoCredentials } from "@/lib/zoho";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Every morning at 10 (vercel.json "schedules"): leads without any team action for two days → sales@; a request to update the panel → the team. */
export async function GET(request: NextRequest) {
  const secret = readEnv("CRON_SECRET");
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new NextResponse("Unauthorized", { status: 401 });
  if (!hasZohoCredentials()) return NextResponse.json({ ok: false, error: "not configured" });
  try {
    const all = await fetchAllZohoLeads(["Full_Name", "Phone", "Mobile", "Lead_Status", "Lead_Source", "Rating", "Created_Time"]);
    const { day, leads } = notUpdated(all);
    const waiting = waitingForTeam(all);
    // Two separate emails: the owner's report (sales@) and the request to the team.
    const [report, request_] = await Promise.all([
      leads.length ? sendTeamCheckEmail(day, leads) : { ok: true, error: undefined },
      waiting.length ? sendTeamRequestEmail(waiting) : { ok: true, error: undefined },
    ]);
    if (!report.ok || !request_.ok) throw new Error([report.error, request_.error].filter(Boolean).join(" / "));
    console.log(`[Team check] report ${leads.length}, request to the team ${waiting.length}`);
    return NextResponse.json({ ok: true, open: leads.length, waiting: waiting.length });
  } catch (err: any) {
    console.error("[Team check]", err);
    await techAlert("team-check", "The daily check of leads without action did not work", "It runs again tomorrow at 10 AM. If this email comes again, it needs a check.", String(err?.message || err)).catch(() => false);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
