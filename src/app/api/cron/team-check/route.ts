import { NextRequest, NextResponse } from "next/server";
import { readEnv } from "@/lib/env";
import { buildOwnerReport, buildTeamEmail, notCalledYet, notUpdated, sendOwnerReport, sendTeamEmail, stageCounts, stageReminders, teamActivity } from "@/lib/team-check";
import { techAlert } from "@/lib/tech-alert";
import { fetchAllZohoLeads, fetchLeadNotesFull, fetchRecentNotesFull, hasZohoCredentials } from "@/lib/zoho";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/**
 * Every morning at 10 (vercel.json "schedules"), see src/lib/team-check.ts:
 * one email to the team with every customer that needs them, one report to the owner about yesterday.
 */
export async function GET(request: NextRequest) {
  const secret = readEnv("CRON_SECRET");
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new NextResponse("Unauthorized", { status: 401 });
  if (!hasZohoCredentials()) return NextResponse.json({ ok: false, error: "not configured" });
  const now = new Date();
  try {
    const all = await fetchAllZohoLeads(["Full_Name", "Phone", "Mobile", "Lead_Status", "Lead_Source", "Rating", "Created_Time", "Modified_Time"]);

    // The team: not called yet + Call later / Visit booked / Visit done without an update for 3, 5, 10, 15 … days.
    const fresh = notCalledYet(all, now);
    const due = await stageReminders(all, fetchLeadNotesFull, now);
    const teamMail = buildTeamEmail(fresh, due, now);
    const team = teamMail ? await sendTeamEmail(teamMail, now) : { ok: true, error: undefined };

    // The owner: what the team did yesterday (India time), untouched leads, customers waiting per stage.
    const yesterday = new Date(now.getTime() - 86_400_000);
    const notes = (await fetchRecentNotesFull(new Date(yesterday.getTime() - 86_400_000))).filter((n) => istDay(new Date(n.at)) === istDay(yesterday));
    const activity = teamActivity(notes);
    const owner = await sendOwnerReport(buildOwnerReport(yesterday, activity, notUpdated(all, now), stageCounts(all)), yesterday);

    if (!team.ok || !owner.ok) throw new Error([team.error, owner.error].filter(Boolean).join(" / "));
    console.log(`[Team check] team: new ${fresh.list.length} (+${fresh.older} older), reminders ${due.length}; owner: ${activity.length} actions yesterday`);
    return NextResponse.json({ ok: true, notCalled: fresh.list.length, older: fresh.older, reminders: due.length, yesterday: activity.length });
  } catch (err: any) {
    console.error("[Team check]", err);
    await techAlert("team-check", "The daily team check did not work", "It runs again tomorrow at 10 AM. If this email comes again, it needs a check.", String(err?.message || err)).catch(() => false);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
