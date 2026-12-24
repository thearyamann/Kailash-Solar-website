import { NextRequest, NextResponse } from "next/server";
import { readEnv } from "@/lib/env";
import { callLaterState, notUpdated, remindToday, sendCallLaterEmail, sendTeamCheckEmail, sendTeamRequestEmail, waitingForTeam, type CallLater } from "@/lib/team-check";
import { LEAD_STATUS } from "@/lib/lead-status";
import { techAlert } from "@/lib/tech-alert";
import { fetchAllZohoLeads, fetchLeadNotesFull, hasZohoCredentials } from "@/lib/zoho";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Every morning at 10 (vercel.json "schedules"): leads without any team action for two days → sales@; a request to update the panel → the team. */
export async function GET(request: NextRequest) {
  const secret = readEnv("CRON_SECRET");
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new NextResponse("Unauthorized", { status: 401 });
  if (!hasZohoCredentials()) return NextResponse.json({ ok: false, error: "not configured" });
  try {
    const all = await fetchAllZohoLeads(["Full_Name", "Phone", "Mobile", "Lead_Status", "Lead_Source", "Rating", "Created_Time", "Modified_Time"]);
    const { day, leads } = notUpdated(all);
    const waiting = waitingForTeam(all);
    // Two separate emails: the owner's report (sales@) and the request to the team.
    const [report, request_] = await Promise.all([
      leads.length ? sendTeamCheckEmail(day, leads) : { ok: true, error: undefined },
      waiting.length ? sendTeamRequestEmail(waiting) : { ok: true, error: undefined },
    ]);
    // "Call later" customers nobody updated for 3, 5, 10, 15 … days: their own email to the team.
    const callLater = await callLaterDue(all);
    const reminder = callLater.length ? await sendCallLaterEmail(callLater) : { ok: true, error: undefined };
    if (!report.ok || !request_.ok || !reminder.ok) throw new Error([report.error, request_.error, reminder.error].filter(Boolean).join(" / "));
    console.log(`[Team check] report ${leads.length}, request to the team ${waiting.length}, call later ${callLater.length}`);
    return NextResponse.json({ ok: true, open: leads.length, waiting: waiting.length, callLater: callLater.length });
  } catch (err: any) {
    console.error("[Team check]", err);
    await techAlert("team-check", "The daily check of leads without action did not work", "It runs again tomorrow at 10 AM. If this email comes again, it needs a check.", String(err?.message || err)).catch(() => false);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

/** "Call later" leads due for a reminder today, longest waiting first. Same phone twice (twins) counts once. */
async function callLaterDue(all: any[]): Promise<CallLater[]> {
  // A tap on the panel changes the lead, so only leads changed since the panel started (17 Dec 2026) can qualify.
  const start = Date.parse("2026-12-17T00:00:00+05:30");
  const leads = all.filter((l) => l.Lead_Status === LEAD_STATUS.CALL_BACK && Date.parse(l.Modified_Time || "") >= start);
  const out: CallLater[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < leads.length; i += 5) {
    const batch = await Promise.all(
      leads.slice(i, i + 5).map(async (lead) => {
        const state = callLaterState(await fetchLeadNotesFull(String(lead.id)));
        return state && remindToday(state.days) ? { lead, ...state } : null;
      })
    );
    for (const c of batch) {
      const phone = String(c?.lead.Phone || c?.lead.Mobile || "").replace(/\D/g, "").slice(-10);
      if (c && !seen.has(phone || String(c.lead.id))) {
        seen.add(phone || String(c.lead.id));
        out.push(c);
      }
    }
  }
  return out.sort((a, b) => b.days - a.days);
}
