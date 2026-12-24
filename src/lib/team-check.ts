import { readEnv } from "@/lib/env";
import { LEAD_STATUS } from "@/lib/lead-status";

/**
 * The daily team check (10 AM, src/app/api/cron/team-check). Owner's rules:
 *
 * 1. The TEAM (kailashsolar.team@gmail.com ONLY) gets one email a day with every customer that needs them, by stage:
 *    - not called yet (New / Not Reachable / Qualified): every day from day 1 to day 30 (older ones: only a count);
 *    - Call later, Visit booked, Visit done / Quotation: on day 3, 5 and 10 without any update, then every 5 days,
 *      until the status changes. Closed customers (Won, Not interested, Junk …) are never in it.
 *    "Update" = a tap on the panel or a comment. A status set directly in Zoho counts from the lead's last change.
 * 2. The OWNER (sales@kailashsolar.com ONLY) gets one report a day: what the team changed yesterday (customer, old →
 *    new status, time, who), their comments, the leads of the day before yesterday that nobody touched, and how many
 *    customers wait in each stage. It also comes when the team did nothing, so that is visible too.
 */
const OWNER_TO = "sales@kailashsolar.com";
const TEAM_TO = "kailashsolar.team@gmail.com";
const NEW_MAX_DAYS = 30;
const PAGE = "https://www.kailashsolar.com/zohoupdate";
const S = LEAD_STATUS;

export const NOT_CALLED: string[] = [S.NEW, S.NOT_REACHABLE, S.QUALIFIED];

/** Stages after the first call, each with its own question for the team. */
export const STAGES = [
  { key: "call", statuses: [S.CALL_BACK] as string[], title: "Call later – please call them today", line: (d: number) => `Call later – it's been ${d} days, no update` },
  { key: "visit", statuses: [S.VISIT_SCHEDULED] as string[], title: "Visit booked – is the visit done?", line: (d: number) => `Visit booked – ${d} days, no update` },
  { key: "order", statuses: [S.VISIT_DONE, S.QUOTATION_SENT] as string[], title: "Visit done – did they order?", line: (d: number) => `Visit done – ${d} days, no update` },
];
export const STAGE_STATUSES = STAGES.flatMap((s) => s.statuses);

const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
export const daysAgo = (d: Date, now: Date) => Math.round((Date.parse(istDay(now)) - Date.parse(istDay(d))) / 86_400_000);
const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const phoneOf = (l: any) => String(l.Phone || l.Mobile || "").replace(/\D/g, "").slice(-10);
const time = (t: number) => new Date(t).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
const dateLabel = (d: Date) => d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "short" });

/** Day 3, 5 and 10 without an update, then every 5 days. */
export const remindToday = (days: number) => days === 3 || days === 5 || (days >= 10 && days % 5 === 0);

/** The same person saved twice counts once; a person already moved on under their other record is not waiting. */
function onePerPerson(leads: any[], waits: (l: any) => boolean): any[] {
  const done = new Set(leads.filter((l) => !waits(l)).map(phoneOf).filter(Boolean));
  const seen = new Set<string>();
  return leads.filter((l) => {
    if (!waits(l)) return false;
    const p = phoneOf(l) || String(l.id);
    if ((phoneOf(l) && done.has(p)) || seen.has(p)) return false;
    seen.add(p);
    return true;
  });
}

const notCalled = (l: any) => NOT_CALLED.includes(l.Lead_Status || S.NEW);

/** Not called yet: day 1 – 30 listed (longest waiting first), older ones only counted. */
export function notCalledYet(leads: any[], now = new Date()): { list: any[]; older: number } {
  const all = onePerPerson(leads, notCalled).filter((l) => l.Created_Time && daysAgo(new Date(l.Created_Time), now) >= 1);
  const list = all.filter((l) => daysAgo(new Date(l.Created_Time), now) <= NEW_MAX_DAYS);
  return { list: list.sort((a, b) => Date.parse(a.Created_Time) - Date.parse(b.Created_Time)), older: all.length - list.length };
}

/** Owner's report: leads of the day before yesterday (India time) that nobody has called. */
export function notUpdated(leads: any[], now = new Date()): { day: Date; leads: any[] } {
  const day = new Date(now.getTime() - 2 * 86_400_000);
  return { day, leads: onePerPerson(leads, (l) => notCalled(l) && Boolean(l.Created_Time) && istDay(new Date(l.Created_Time)) === istDay(day)) };
}

type Note = { title: string; content: string; at: number };
const TAP = /^Team update @(\S+) \| (.+)$/;
const COMMENT = /^Team comment @(\S+)(?: \| (.*))?$/;

/** A panel tap read back from its note: old → new status and who tapped. */
export function readTap(n: Note): { at: number; from: string; to: string; by: string } | null {
  const m = n.title.match(TAP);
  const at = m ? Date.parse(m[1]) : NaN;
  if (!m || !Number.isFinite(at)) return null;
  const c = n.content.match(/^Changed from "([^"]+)" to "([^"]+)"/);
  return { at, from: c?.[1] || "?", to: m[2], by: n.content.match(/ by ([^(]+?) on the team page/)?.[1]?.trim() || "" };
}
export function readComment(n: Note): { at: number; text: string; by: string } | null {
  const m = n.title.match(COMMENT);
  const at = m ? Date.parse(m[1]) : NaN;
  return m && Number.isFinite(at) ? { at, text: n.content, by: (m[2] || "").trim() } : null;
}

/**
 * Since when a customer has had no update in their current stage: the newest tap that set this status, or the
 * lead's last change in Zoho when the status was set there; a later comment counts as an update too.
 */
export function waitingSince(lead: any, notes: Note[]): { since: number; comment: string } {
  const taps = notes.map(readTap).filter((t): t is NonNullable<ReturnType<typeof readTap>> => Boolean(t)).sort((a, b) => b.at - a.at);
  const comments = notes.map(readComment).filter((c): c is NonNullable<ReturnType<typeof readComment>> => Boolean(c)).sort((a, b) => b.at - a.at);
  const changed = Date.parse(lead.Modified_Time || lead.Created_Time || "") || 0;
  const tapSet = taps[0] && taps[0].to === lead.Lead_Status ? taps[0].at : changed;
  return { since: Math.max(tapSet, comments[0]?.at || 0), comment: String(comments[0]?.text || "").slice(0, 200) };
}

export type Due = { lead: any; stage: string; days: number; comment: string };

/** Customers of the later stages that need a reminder today. `notesOf` reads one lead's notes. */
export async function stageReminders(leads: any[], notesOf: (id: string) => Promise<Note[]>, now = new Date()): Promise<Due[]> {
  const open = onePerPerson(leads, (l) => STAGE_STATUSES.includes(l.Lead_Status));
  const out: Due[] = [];
  for (let i = 0; i < open.length; i += 5) {
    const batch = await Promise.all(
      open.slice(i, i + 5).map(async (lead) => {
        const notes = await notesOf(String(lead.id)).catch(() => [] as Note[]);
        const { since, comment } = waitingSince(lead, notes);
        const days = daysAgo(new Date(since), now);
        const stage = STAGES.find((s) => s.statuses.includes(lead.Lead_Status))!;
        return since && remindToday(days) ? { lead, stage: stage.key, days, comment } : null;
      })
    );
    out.push(...batch.filter((x): x is Due => Boolean(x)));
  }
  return out.sort((a, b) => b.days - a.days);
}

type Row = { name: string; p: string; info: string };
const row = (l: any, extra = ""): Row => ({
  name: String(l.Full_Name || "Customer"),
  p: phoneOf(l),
  info: [extra, l.Lead_Source, l.Rating && `Bill ${l.Rating}`].filter(Boolean).join(" · "),
});
const rowsText = (rows: Row[]) => rows.map((r) => `${r.name} – ${r.p || "no phone"}${r.info ? ` – ${r.info}` : ""}`);
const rowsHtml = (rows: Row[]) =>
  rows
    .map(
      (r) =>
        `<div style="border:1px solid #DCE5F2;border-radius:12px;padding:12px 14px;margin:0 0 8px"><b>${esc(r.name)}</b><br>${
          r.p ? `<a href="tel:+91${esc(r.p)}" style="color:#133B76">${esc(r.p.slice(0, 5) + " " + r.p.slice(5))}</a>` : "No phone number"
        }${r.info ? `<br><span style="color:#5B6B85;font-size:14px">${esc(r.info)}</span>` : ""}</div>`
    )
    .join("\n");
const button = (label: string) =>
  `<a href="${PAGE}" style="background:#133B76;color:#fff;padding:14px 24px;border-radius:12px;text-decoration:none;font-weight:bold;display:inline-block">${label}</a>`;
const h3 = (t: string) => `<h3 style="margin:24px 0 10px;color:#133B76;font-size:18px">${esc(t)}</h3>`;
const wrap = (inner: string) => `<div style="font-family:Arial,sans-serif;max-width:560px;color:#16233B;font-size:16px;line-height:1.5">${inner}</div>`;

type Mail = { subject: string; html: string; text: string };

/** The team's one email of the day: every customer that needs them, by stage, with name and phone. */
export function buildTeamEmail(fresh: { list: any[]; older: number }, due: Due[], now = new Date()): Mail | null {
  const sections: { title: string; rows: Row[] }[] = [];
  if (fresh.list.length) {
    sections.push({
      title: "Not called yet",
      rows: fresh.list.map((l) => {
        const d = daysAgo(new Date(l.Created_Time), now);
        return row(l, `Waiting ${d} day${d === 1 ? "" : "s"}`);
      }),
    });
  }
  for (const s of STAGES) {
    const mine = due.filter((d) => d.stage === s.key);
    if (mine.length) {
      sections.push({
        title: s.title,
        rows: mine.map((d) => {
          const r = row(d.lead, s.line(d.days));
          return d.comment ? { ...r, info: `${r.info} · Last comment: "${d.comment}"` } : r;
        }),
      });
    }
  }
  const n = sections.reduce((a, s) => a + s.rows.length, 0);
  if (!n && !fresh.older) return null;
  const subject = `Please update ${n} customer${n === 1 ? "" : "s"} today`;
  const ask = "We request you to please call these customers today and update the panel.";
  const how = "After each call, open the customer in the panel and tap what they said, or write a comment.";
  const older = fresh.older ? `Also ${fresh.older} older customer${fresh.older === 1 ? " has" : "s have"} not been called (more than ${NEW_MAX_DAYS} days). They are in the panel under "New".` : "";
  const text = [
    "Hello team,", "", ask, how, "", `Update the panel: ${PAGE}`,
    ...sections.flatMap((s) => ["", `${s.title} (${s.rows.length})`, ...rowsText(s.rows)]),
    ...(older ? ["", older] : []), "", "Thank you,", "Kailash Solar",
  ].join("\n");
  const html = wrap(
    `<p style="margin:0 0 12px">Hello team,</p><p style="margin:0 0 12px"><b>${ask}</b></p><p style="margin:0 0 18px">${how}</p>
<p style="margin:0 0 8px">${button("Update the panel")}</p>
${sections.map((s) => h3(`${s.title} (${s.rows.length})`) + rowsHtml(s.rows)).join("\n")}
${older ? `<p style="margin:18px 0 0;color:#5B6B85">${esc(older)}</p>` : ""}
<p style="margin:18px 0 0">Thank you,<br>Kailash Solar</p>`
  );
  return { subject, html, text };
}

export type Activity = { lead: string; at: number; kind: "tap" | "comment"; from?: string; to?: string; text?: string; by: string };

/** What the team did on the panel in one day, from that day's notes (oldest first). */
export function teamActivity(notes: (Note & { leadName: string })[]): Activity[] {
  return notes
    .flatMap((n): Activity[] => {
      const t = readTap(n);
      if (t) return [{ lead: n.leadName || "Customer", at: t.at, kind: "tap", from: t.from, to: t.to, by: t.by }];
      const c = readComment(n);
      return c ? [{ lead: n.leadName || "Customer", at: c.at, kind: "comment", text: c.text.slice(0, 200), by: c.by }] : [];
    })
    .sort((a, b) => a.at - b.at);
}

/** The owner's daily report (sales@ only). */
export function buildOwnerReport(day: Date, activity: Activity[], untouched: { day: Date; leads: any[] }, counts: Record<string, number>): Mail {
  const taps = activity.filter((a) => a.kind === "tap");
  const people = new Set(activity.map((a) => a.lead)).size;
  const subject = taps.length || activity.length
    ? `Team report ${dateLabel(day)}: ${taps.length} update${taps.length === 1 ? "" : "s"} on ${people} customer${people === 1 ? "" : "s"}`
    : `Team report ${dateLabel(day)}: NO updates by the team`;
  const line = (a: Activity) =>
    `${time(a.at)} – ${a.lead}: ${a.kind === "tap" ? `${a.from} → ${a.to}` : `comment "${a.text}"`}${a.by ? ` (by ${a.by})` : ""}`;
  const countLines = Object.entries(counts).map(([k, v]) => `${k}: ${v}`);
  const untouchedTitle = untouched.leads.length
    ? `Not called: ${untouched.leads.length} lead${untouched.leads.length === 1 ? "" : "s"} from ${dateLabel(untouched.day)} (2 days, no action)`
    : "";
  const text = [
    subject, "",
    activity.length ? "What the team did:" : "The team made no update on the panel that day.",
    ...activity.map(line),
    ...(untouchedTitle ? ["", untouchedTitle, ...rowsText(untouched.leads.map((l) => row(l)))] : []),
    "", "Customers waiting now:", ...countLines, "", `Panel: ${PAGE}`,
  ].join("\n");
  const html = wrap(
    `<h2 style="margin:0 0 12px;color:#133B76;font-size:21px">${esc(subject)}</h2>
${activity.length
  ? `<p style="margin:0 0 8px"><b>What the team did</b></p>${activity.map((a) => `<div style="padding:6px 0;border-bottom:1px solid #EEF2F8">${esc(line(a))}</div>`).join("")}`
  : `<p style="margin:0 0 8px;padding:12px 14px;border-radius:12px;background:#FFF1E8;color:#9A3412;font-weight:bold">The team made no update on the panel that day.</p>`}
${untouchedTitle ? h3(untouchedTitle) + rowsHtml(untouched.leads.map((l) => row(l))) : ""}
${h3("Customers waiting now")}${countLines.map((l) => `<div>${esc(l)}</div>`).join("")}
<p style="margin:20px 0 0">${button("Open the panel")}</p>`
  );
  return { subject, html, text };
}

/** How many customers wait in each open stage (one per person). */
export function stageCounts(leads: any[]): Record<string, number> {
  const count = (statuses: string[]) => onePerPerson(leads, (l) => statuses.includes(l.Lead_Status || S.NEW)).length;
  return {
    "Not called yet": count(NOT_CALLED),
    "Call later": count([S.CALL_BACK]),
    "Visit booked": count([S.VISIT_SCHEDULED]),
    "Visit done / quotation": count([S.VISIT_DONE, S.QUOTATION_SENT]),
  };
}

export const sendTeamEmail = (mail: Mail, now = new Date()) => sendTo(TEAM_TO, mail, `team-request-${istDay(now)}`);
export const sendOwnerReport = (mail: Mail, day: Date) => sendTo(OWNER_TO, mail, `team-report-${istDay(day)}`);

/** One address per email. The same day's email can't go twice (key), even if the timer runs twice. */
async function sendTo(to: string, mail: Mail, dedupeKey: string): Promise<{ ok: boolean; error?: string }> {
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
