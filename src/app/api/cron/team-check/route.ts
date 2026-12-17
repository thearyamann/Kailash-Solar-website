import { NextRequest, NextResponse } from "next/server";
import { readEnv } from "@/lib/env";
import { notUpdated, sendTeamCheckEmail } from "@/lib/team-check";
import { techAlert } from "@/lib/tech-alert";
import { fetchAllZohoLeads, hasZohoCredentials } from "@/lib/zoho";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Every morning at 10 (vercel.json "schedules"): leads without any team action for two days → sales@ only. */
export async function GET(request: NextRequest) {
  const secret = readEnv("CRON_SECRET");
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new NextResponse("Unauthorized", { status: 401 });
  if (!hasZohoCredentials()) return NextResponse.json({ ok: false, error: "not configured" });
  try {
    const { day, leads } = notUpdated(await fetchAllZohoLeads(["Full_Name", "Phone", "Mobile", "Lead_Status", "Lead_Source", "Rating", "Created_Time"]));
    if (!leads.length) return NextResponse.json({ ok: true, open: 0 });
    const sent = await sendTeamCheckEmail(day, leads);
    if (!sent.ok) throw new Error(sent.error);
    console.log(`[Team check] ${leads.length} leads without action, email sent`);
    return NextResponse.json({ ok: true, open: leads.length });
  } catch (err: any) {
    console.error("[Team check]", err);
    await techAlert("team-check", "The daily check of leads without action did not work", "It runs again tomorrow at 10 AM. If this email comes again, it needs a check.", String(err?.message || err)).catch(() => false);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
