import { readEnv } from "@/lib/env";
import { LEAD_STATUS } from "@/lib/lead-status";

/**
 * Owner's rule (17 Dec 2026): when the team took no action on a lead for two days (no Visit booked, Call later or
 * Not interested), one email says so, to sales@kailashsolar.com ONLY. Each lead is mentioned once: on Wednesday
 * morning the email is about Monday's leads.
 *
 * Separately, the team gets its own request to update the panel (kailashsolar.team@gmail.com ONLY): every morning,
 * with all customers waiting for one day or more, until they are updated (not older than a week).
 */
const TO = "sales@kailashsolar.com";
const TEAM_TO = "kailashsolar.team@gmail.com";
const TEAM_MAX_DAYS = 7;
const NO_ACTION: string[] = [LEAD_STATUS.NEW, LEAD_STATUS.NOT_REACHABLE];
const PAGE = "https://www.kailashsolar.com/zohoupdate";

const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const phoneOf = (l: any) => String(l.Phone || l.Mobile || "").replace(/\D/g, "").slice(-10);

/** Leads without any action that pass `when`. The same phone counts once; updated under another record = updated. */
function withoutAction(leads: any[], when: (created: Date) => boolean): any[] {
  const waits = (l: any) => NO_ACTION.includes(l.Lead_Status || LEAD_STATUS.NEW);
  const done = new Set(leads.filter((l) => !waits(l)).map(phoneOf).filter(Boolean));
  const seen = new Set<string>();
  return leads.filter((l) => {
    if (!l.Created_Time || !waits(l) || !when(new Date(l.Created_Time))) return false;
    const p = phoneOf(l) || String(l.id);
    if (done.has(p) || seen.has(p)) return false;
    seen.add(p);
    return true;
  });
}

/** Leads of the day before yesterday (India time) that nobody has updated. */
export function notUpdated(leads: any[], now = new Date()): { day: Date; leads: any[] } {
  const day = new Date(now.getTime() - 2 * 86_400_000);
  return { day, leads: withoutAction(leads, (d) => istDay(d) === istDay(day)) };
}

const daysAgo = (d: Date, now: Date) => Math.round((Date.parse(istDay(now)) - Date.parse(istDay(d))) / 86_400_000);

/** For the team: everybody waiting since yesterday or longer, the longest first. */
export function waitingForTeam(leads: any[], now = new Date()): any[] {
  return withoutAction(leads, (d) => {
    const n = daysAgo(d, now);
    return n >= 1 && n <= TEAM_MAX_DAYS;
  }).sort((a, b) => Date.parse(a.Created_Time) - Date.parse(b.Created_Time));
}

const row = (l: any, extra = "") => {
  const p = phoneOf(l);
  return { name: String(l.Full_Name || "Customer"), p, info: [extra, l.Lead_Source, l.Rating && `Bill ${l.Rating}`].filter(Boolean).join(" · ") };
};
const listText = (rows: ReturnType<typeof row>[]) => rows.map((r) => `${r.name} – ${r.p}${r.info ? ` – ${r.info}` : ""}`);
const listHtml = (rows: ReturnType<typeof row>[]) =>
  rows
    .map(
      (r) => `<div style="border:1px solid #DCE5F2;border-radius:12px;padding:12px 14px;margin:0 0 8px"><b>${esc(r.name)}</b><br><a href="tel:+91${esc(r.p)}" style="color:#133B76">${esc(r.p.slice(0, 5) + " " + r.p.slice(5))}</a>${r.info ? `<br><span style="color:#5B6B85;font-size:14px">${esc(r.info)}</span>` : ""}</div>`
    )
    .join("\n");
const button = (label: string) =>
  `<a href="${PAGE}" style="background:#133B76;color:#fff;padding:14px 24px;border-radius:12px;text-decoration:none;font-weight:bold;display:inline-block">${label}</a>`;

/** The team's own email: a polite request with the link to the panel. */
export function buildTeamRequestEmail(leads: any[], now = new Date()): { subject: string; html: string; text: string } {
  const n = leads.length;
  const subject = `Please update the customer panel: ${n} customer${n === 1 ? " is" : "s are"} waiting`;
  const rows = leads.map((l) => {
    const d = daysAgo(new Date(l.Created_Time), now);
    return row(l, `Waiting ${d} day${d === 1 ? "" : "s"}`);
  });
  const ask = "We request you to please update the panel right now. These customers have no update yet.";
  const how = "Please call each customer, then tap what they said: Visit booked, Call later or Not interested.";
  const text = ["Hello team,", "", ask, how, "", `Update the panel: ${PAGE}`, "", ...listText(rows), "", "Thank you,", "Kailash Solar"].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#16233B;font-size:16px;line-height:1.5">
<p style="margin:0 0 12px">Hello team,</p><p style="margin:0 0 12px"><b>${ask}</b></p><p style="margin:0 0 18px">${how}</p>
<p style="margin:0 0 22px">${button("Update the panel")}</p>
${listHtml(rows)}
<p style="margin:18px 0 0">Thank you,<br>Kailash Solar</p></div>`;
  return { subject, html, text };
}

export function buildTeamCheckEmail(day: Date, leads: any[]): { subject: string; html: string; text: string } {
  const weekday = day.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long" });
  const date = day.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
  const n = leads.length;
  const subject = `Your team has not updated ${n} lead${n === 1 ? "" : "s"} from ${weekday} (${date})`;
  const rows = leads.map((l) => row(l));
  const intro = `No action for 2 days: no Visit booked, Call later or Not interested.`;
  const text = [subject, "", intro, "", ...listText(rows), "", `Update them here: ${PAGE}`].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#16233B;font-size:16px;line-height:1.5">
<h2 style="margin:0 0 6px;color:#133B76;font-size:21px">${esc(subject)}</h2><p style="margin:0 0 16px">${intro}</p>
${listHtml(rows)}
<p style="margin:18px 0 0">${button("Open the update page")}</p></div>`;
  return { subject, html, text };
}

/**
 * "Call later" reminders (owner, 24 Dec 2026): a customer the team marked "Call later" on the panel and did not update
 * since (no new tap, no comment) is sent to the team on day 3, 5 and 10, then every 5 days, until the status changes
 * (Visit booked, Not interested, Closed, Won …). Only "Call later" set on the panel counts (its tap time is known).
 */
export type CallLater = { lead: any; since: number; days: number; comment: string };
const TAP = /^Team update @(\S+) \| (.+)$/;
const COMMENT = /^Team comment @(\S+)$/;
export const remindToday = (days: number) => days === 3 || days === 5 || (days >= 10 && days % 5 === 0);

/** From one lead's notes: when the team last touched it and its newest comment. null = "Call later" not set on the panel. */
export function callLaterState(notes: { title: string; content: string; at: number }[], now = new Date()): Omit<CallLater, "lead"> | null {
  const taps = notes.flatMap((n) => {
    const m = n.title.match(TAP);
    const at = m ? Date.parse(m[1]) : NaN;
    return m && Number.isFinite(at) ? [{ at, status: m[2] }] : [];
  });
  const lastTap = taps.sort((a, b) => b.at - a.at)[0];
  if (!lastTap || lastTap.status !== LEAD_STATUS.CALL_BACK) return null;
  const comments = notes
    .flatMap((n) => {
      const m = n.title.match(COMMENT);
      const at = m ? Date.parse(m[1]) : NaN;
      return m && Number.isFinite(at) ? [{ at, text: n.content }] : [];
    })
    .sort((a, b) => b.at - a.at);
  const since = Math.max(lastTap.at, comments[0]?.at || 0);
  return { since, days: daysAgo(new Date(since), now), comment: String(comments[0]?.text || "").slice(0, 200) };
}

export function buildCallLaterEmail(list: CallLater[]): { subject: string; html: string; text: string } {
  const n = list.length;
  const subject = `Call later: please call ${n} customer${n === 1 ? "" : "s"} today`;
  const rows = list.map((c) => {
    const r = row(c.lead, `Call later – it's been ${c.days} days, no update`);
    return c.comment ? { ...r, info: `${r.info} · Last comment: "${c.comment}"` } : r;
  });
  const ask = "These customers asked us to call them later. Please call them today.";
  const how = "After the call, open the customer in the panel and tap what they said (Visit booked, Call later or Not interested), or write a comment.";
  const text = ["Hello team,", "", ask, how, "", `Update the panel: ${PAGE}`, "", ...listText(rows), "", "Thank you,", "Kailash Solar"].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#16233B;font-size:16px;line-height:1.5">
<p style="margin:0 0 12px">Hello team,</p><p style="margin:0 0 12px"><b>${ask}</b></p><p style="margin:0 0 18px">${how}</p>
<p style="margin:0 0 22px">${button("Update the panel")}</p>
${listHtml(rows)}
<p style="margin:18px 0 0">Thank you,<br>Kailash Solar</p></div>`;
  return { subject, html, text };
}

export const sendCallLaterEmail = (list: CallLater[], now = new Date()) => sendTo(TEAM_TO, buildCallLaterEmail(list), `team-calllater-${istDay(now)}`);

export const sendTeamCheckEmail = (day: Date, leads: any[]) => sendTo(TO, buildTeamCheckEmail(day, leads), `team-check-${istDay(day)}`);
export const sendTeamRequestEmail = (leads: any[], now = new Date()) => sendTo(TEAM_TO, buildTeamRequestEmail(leads, now), `team-request-${istDay(now)}`);

/** One address per email. The same day's email can't go twice (key), even if the timer runs twice. */
async function sendTo(to: string, mail: { subject: string; html: string; text: string }, dedupeKey: string): Promise<{ ok: boolean; error?: string }> {
  const key = readEnv("RESEND_API_KEY");
  if (!key) return { ok: false, error: "RESEND_API_KEY not set" };
  const send = () =>
    fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": dedupeKey },
      body: JSON.stringify({ from: readEnv("LEAD_EMAIL_FROM", "Kailash Solar Leads <leads@app.kailashsolar.com>"), to: [to], ...mail }),
    });
  let error = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await send();
      if (res.ok) return { ok: true };
      error = `${res.status} ${(await res.text()).slice(0, 200)}`;
      if (res.status < 500 && res.status !== 429) break;
    } catch (err: any) {
      error = err?.message || "network error";
    }
    if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1500));
  }
  return { ok: false, error };
}
