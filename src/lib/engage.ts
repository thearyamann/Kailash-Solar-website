/**
 * Free automatic follow-ups on WhatsApp (owner's request, 14 Dec 2026).
 *
 * After a customer writes to us, WhatsApp allows normal messages for 24 hours (free up to 1,000 a month per number).
 * If they stay quiet we send up to three different messages (owner's timing, 14 Dec 2026):
 *   "first"  2 hours (1 hour if they look interested): continue where they stopped (a visit not yet confirmed with
 *            the tap, a referral half-way, a price / EMI question), or don't miss the subsidy
 *   (no 8-hour message: owner removed it, 15 Dec 2026)
 *   "evening" about 7 PM, only for people who wrote that day between 9 AM and noon: they would otherwise hear
 *            nothing until the next morning (owner, 17 Dec 2026). They skip the 16-hour one, so never more than three.
 *   "16h"    16 hours: be ready for the subsidy form
 *   "offer"  20 hours: the ₹3,000 Refer & Earn offer with its image, once per customer, ever; "last" if they had it
 * If the night skipped some, only the latest one is sent, never several together.
 * Any new message from the customer restarts the clock.
 *
 * Never sent at night, after "stop", when the team is already handling a request, or outside the 24 hours
 * (templates, which cost money, are never used here).
 *
 * This file only decides (no network). State = note titles on the customer's Zoho lead:
 *   'WhatsApp: "…"' / "Referral – ask …"   the customer wrote (the note's creation time is used)
 *   "Bot – team @<ISO> | <intent>"         a request was passed to the team
 *   "Bot – nudge @<ISO> | first|8h|evening|16h|offer|last|visit1-3|ni1-2|won"      one of these follow-ups was sent
 */
import { LEAD_STATUS, NO_FOLLOWUP_STATUSES } from "@/lib/lead-status";
import { emailedWithin } from "@/lib/lead-email";
import { parseStep } from "@/lib/referral-flow";
import { detectIntent, stateFromNotes, type Intent } from "@/lib/whatsapp-bot";

export type NudgeKind = "first" | "8h" | "evening" | "16h" | "offer" | "last" | StatusKind;
/** Messages that follow the status the team set on /zohoupdate (owner, 17 Dec 2026). */
export type StatusKind = "visit1" | "visit2" | "visit3" | "ni1" | "ni2" | "won";
const RANK: Record<NudgeKind, number> = { first: 1, "8h": 2, evening: 2, "16h": 3, offer: 4, last: 4, visit1: 0, visit2: 0, visit3: 0, ni1: 0, ni2: 0, won: 0 };
/** What they were in the middle of, so the follow-up continues exactly there (owner's rule). */
export type Topic = "visit" | "price" | "emi";
export type Nudge = { kind: NudgeKind; topic?: Topic; customer?: boolean; referral?: { step: "ask name" | "ask phone"; friend?: string } };
export type TimedNote = { title: string; at: number };

const MIN = 60_000;
const HOUR = 60 * MIN;
const FIRST_AFTER = 2 * HOUR;
/** Sooner for people who look interested (see looksInterested). */
const FIRST_AFTER_INTERESTED = 1 * HOUR;
const ENGAGED_MESSAGES = 3;
const INTEREST_INTENTS: Intent[] = ["price", "emi", "refer", "visit", "interested", "call", "warranty", "netmeter", "battery"];
const THIRD_AFTER = 16 * HOUR;
const OFFER_AFTER = 20 * HOUR;
/** Safety margin before WhatsApp closes the 24-hour window. */
const WINDOW_END = 23.5 * HOUR;
const GAP_BETWEEN = 3.5 * HOUR;
/** Never more than three automatic messages to one person in 24 hours (owner, 17 Dec 2026). */
const MAX_PER_DAY = 3;
/** India time, 24h clock. The timer itself also only runs in these hours. */
const DAY_START = 8;
const EVENING_START = 19;
const EVENING_END = 21;
const DAY_END = 23; // owner, 15 Dec 2026: evenings and nights are when most people use their phone

/** Requests where the customer was told "our team will call you": the team takes over, the bot stays quiet. */
// Only these reach the team (email); after them the automatic follow-ups stay quiet.
export const TEAM_INTENTS: Intent[] = ["visit_yes", "area", "call", "location", "visit_again", "call_again", "go_visit", "go_call"];

export const teamNoteTitle = (intent: Intent) => `Bot – team @${new Date().toISOString()} | ${intent}`;
export const nudgeNoteTitle = (kind: NudgeKind, iso = new Date().toISOString()) => `Bot – nudge @${iso} | ${kind}`;
/** WhatsApp refused or could not deliver that message (same time as its nudge note), so it may be tried again. */
export const notSentTitle = (kind: string, iso: string) => `Bot – not sent @${iso} | ${kind}`;
/** The short utility message that went out because WhatsApp blocked the marketing one (owner, 17 Dec 2026). */
export const backupTitle = (kind: string, iso: string) => `Bot – backup @${iso} | ${kind}`;
export const backupFailedTitle = (kind: string, iso: string) => `Bot – backup not sent @${iso} | ${kind}`;
export const gotBackup = (titles: string[], kind: string) =>
  titles.some((t) => {
    const m = t.match(/^Bot – backup @(\S+) \| (\S+)$/);
    return Boolean(m && m[2] === kind && !titles.includes(backupFailedTitle(kind, m[1])));
  });
/** It failed before: send it without the picture this time. */
export const failedBefore = (titles: string[], kind: string) => titles.some((t) => t.match(FAILED)?.[2] === kind);
const MAX_TRIES = 3;
const FAILED = /^Bot – not sent @(\S+) \| (\S+)$/;
/** Note titles without the follow-ups that failed. After three failures of one message it counts as sent: stop trying. */
function withoutFailed(titles: string[]): string[] {
  const failed = titles.map((t) => t.match(FAILED)).filter((m): m is RegExpMatchArray => Boolean(m));
  if (!failed.length) return titles;
  return titles.filter((t) => {
    const m = t.match(/^Bot – nudge @(\S+) \| (\S+)$/);
    if (!m || failed.filter((f) => f[2] === m[2]).length >= MAX_TRIES) return true;
    return !failed.some((f) => f[1] === m[1] && f[2] === m[2]);
  });
}

const isInbound = (t: string) => /^WhatsApp: (?!Opted out)/i.test(t) || /^Referral – (ask name|ask phone|done) @/.test(t);

/** Time of the customer's newest message in these notes, or null. */
export function lastInboundAt(notes: TimedNote[]): number | null {
  const times = notes.filter((n) => isInbound(n.title)).map((n) => n.at);
  return times.length ? Math.max(...times) : null;
}

/** Cheap first check with only the last day's notes, so most leads need no further CRM calls. */
export const windowOpen = (lastInbound: number, now: number) => now - lastInbound >= FIRST_AFTER_INTERESTED && now - lastInbound < WINDOW_END;

const saidIn = (title: string) => title.match(/^WhatsApp: "(.*?)"?$/)?.[1] ?? null;

/** Chatted a lot (3+ messages today) or asked about price, EMI, referral or a visit. */
export function looksInterested(recent: TimedNote[]): boolean {
  const said = recent.map((n) => saidIn(n.title)).filter((s): s is string => s !== null);
  return (
    said.length >= ENGAGED_MESSAGES ||
    recent.some((n) => /^Referral – (ask name|ask phone) @/.test(n.title)) ||
    said.some((s) => INTEREST_INTENTS.includes(detectIntent({ type: "text" }, s)))
  );
}

const istHour = (t: number) => ((t + 5.5 * HOUR) % (24 * HOUR)) / HOUR;

/**
 * @param recent notes of the last 24 hours with their creation time
 * @param allTitles every note title on the lead
 */
export function planNudge(recent: TimedNote[], allTitles: string[], status: string | null | undefined, now = Date.now()): Nudge | null {
  allTitles = withoutFailed(allTitles);
  const byStatus = statusNudge(recent, allTitles, status, now);
  if (byStatus !== undefined) return byStatus;
  // "Call later" tapped: a request from before that tap has been handled, so normal follow-ups go on.
  const later = tappedAt(allTitles, LEAD_STATUS.CALL_BACK);
  const open = later === null ? recent : recent.filter((n) => !(/^Bot – team @/.test(n.title) && n.at < later));
  const nudge = nextNudge(open, allTitles, status, now);
  // The team spoke to them and marked "Call later": the request is no longer waiting, so normal follow-ups go on.
  if ((status || "").trim() === LEAD_STATUS.CALL_BACK) return nudge;
  // Already booked or asked for a call (website form or a tap): never "book now" again while the team has the request.
  // Only a half-finished referral is still continued.
  const requested = emailedWithin(allTitles, now) || recent.some((n) => /^Website (Site Visit Booked|Lead:)/i.test(n.title));
  return nudge && requested && !nudge.referral ? null : nudge;
}

/**
 * Written when the team taps a status on /zohoupdate. Owner's rule (17 Dec 2026): status messages start only from such
 * a tap (any customer, old or new). A status set earlier, or directly in Zoho, sends nothing.
 */
export const teamUpdateTitle = (status: string) => `Team update @${new Date().toISOString()} | ${status}`;

/** When the team set this status on the page, or null if their newest tap was something else (e.g. Undo). */
function tappedAt(allTitles: string[], status: string): number | null {
  const taps = allTitles.flatMap((t) => {
    const m = t.match(/^Team update @(\S+) \| (.+)$/);
    const at = m ? Date.parse(m[1]) : NaN;
    return m && Number.isFinite(at) ? [{ at, status: m[2] }] : [];
  });
  const newest = taps.sort((a, b) => b.at - a.at)[0];
  return newest && newest.status === status ? newest.at : null;
}

const STATUS_STEPS: Record<string, NudgeKind[]> = {
  [LEAD_STATUS.VISIT_DONE]: ["visit1", "visit2", "visit3"],
  [LEAD_STATUS.NOT_INTERESTED]: ["ni1", "ni2", "offer"],
  [LEAD_STATUS.WON]: ["won"],
};
const SECOND_AFTER = 8 * HOUR;
/** The team taps Undo within seconds; waiting a little means a wrong tap sends nothing. */
const AFTER_TAP = 10 * MIN;
/** A paid message still goes out up to three days after the tap (night, Meta or Zoho down, a retry …). */
export const TAP_VALID = 72 * HOUR;
/** Meta (error 131049, marketing limit per person): wait at least 24 hours before sending it again. */
const PAID_RETRY = 24.5 * HOUR;

/** The first message of a status (also its paid version), or null when the status has none. */
export const paidKindFor = (status: string): StatusKind | null => (STATUS_STEPS[status]?.[0] as StatusKind) || null;
const gotStatusMessage = (titles: string[], steps: NudgeKind[]) =>
  titles.some((t) => /^Bot – nudge @/.test(t) && steps.some((k) => t.endsWith(`| ${k}`)));

/**
 * For the team page, after the newest tap with a message of its own: "sent", or "failed" when neither the message nor
 * its backup got through, so somebody should call. null = nothing was sent.
 */
export function deliveryState(titles: string[]): "sent" | "failed" | null {
  const tap = titles
    .map((t) => t.match(/^Team update @(\S+) \| (.+)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]))[0];
  const kind = tap ? paidKindFor(tap[2]) : null;
  if (!tap || !kind) return null;
  if (gotBackup(titles, kind)) return "sent";
  const tries = titles.flatMap((t) => {
    const m = t.match(/^Bot – nudge @(\S+) \| (\S+)$/);
    return m && m[2] === kind ? [m[1]] : [];
  });
  if (!tries.length) return null;
  return tries.some((iso) => !titles.includes(notSentTitle(kind, iso))) ? "sent" : "failed";
}

/** WhatsApp blocked the paid message: may the short backup go now? Same status, not stopped, window still closed. */
export function backupAllowed(recent: TimedNote[], allTitles: string[], status: string | null | undefined, kind: string, now = Date.now()): boolean {
  const s = (status || "").trim();
  const hour = istHour(now);
  const last = lastInboundAt(recent);
  return (
    paidKindFor(s) === kind && tappedAt(allTitles, s) !== null && hour >= DAY_START && hour < DAY_END &&
    !allTitles.some((t) => /^WhatsApp: Opted out/i.test(t)) && !gotBackup(allTitles, kind) &&
    (last === null || now - last >= 24 * HOUR)
  );
}

/** For the team page: what the customer gets after this tap. */
export function messageAfterTap(notes: TimedNote[], status: string, now = Date.now()): "free" | "paid" | null {
  const steps = STATUS_STEPS[status];
  const titles = withoutFailed(notes.map((n) => n.title));
  if (!steps || titles.some((t) => /^WhatsApp: Opted out/i.test(t)) || gotStatusMessage(titles, steps)) return null;
  const last = lastInboundAt(notes);
  return last !== null && now + AFTER_TAP - last < WINDOW_END ? "free" : gotBackup(titles, steps[0]) ? null : "paid";
}

/**
 * The 24 hours are closed after a tap on /zohoupdate: the first message of that status goes out once as a paid
 * marketing template (owner, 17 Dec 2026: same message and picture, no utility message before it).
 */
export function planPaid(recent: TimedNote[], allTitles: string[], status: string | null | undefined, now = Date.now()): StatusKind | null {
  const s = (status || "").trim();
  const steps = STATUS_STEPS[s];
  const marked = steps ? tappedAt(allTitles, s) : null;
  if (!steps || marked === null || now - marked < AFTER_TAP || now - marked >= TAP_VALID) return null;
  // It failed a short while ago (e.g. WhatsApp's marketing limit for this person): wait before the next try.
  if (allTitles.some((t) => t.match(FAILED)?.[2] === steps[0] && now - Date.parse(t.match(FAILED)![1]) < PAID_RETRY)) return null;
  if (gotBackup(allTitles, steps[0])) return null;
  allTitles = withoutFailed(allTitles);
  const hour = istHour(now);
  if (hour < DAY_START || hour >= DAY_END) return null;
  const last = lastInboundAt(recent);
  if (last !== null && now - last < 24 * HOUR) return null; // still open: the free message is used
  if (allTitles.some((t) => /^WhatsApp: Opted out/i.test(t)) || gotStatusMessage(allTitles, steps)) return null;
  return steps[0] as StatusKind;
}

/**
 * "Visit done" and "Not interested": three messages, one round per customer, ever. "Won": one thank-you with the
 * referral offer. Free messages only (inside 24 hours of the customer's last message).
 * undefined = this status has no messages of its own, use the normal rules.
 */
function statusNudge(recent: TimedNote[], allTitles: string[], status: string | null | undefined, now: number): Nudge | null | undefined {
  const s = (status || "").trim();
  const steps = STATUS_STEPS[s];
  if (!steps) return undefined;
  const last = lastInboundAt(recent);
  const marked = tappedAt(allTitles, s);
  if (last === null || marked === null) return null;
  const sent = allTitles.flatMap((t) => {
    const m = t.match(/^Bot – nudge @(\S+) \| (\S+)/);
    const at = m ? Date.parse(m[1]) : NaN;
    return m && Number.isFinite(at) ? [{ at, kind: m[2] as NudgeKind }] : [];
  });
  const hour = istHour(now);
  // The first message after the team's tap always goes: the limit and the pause are for automatic reminders only.
  const first = !steps.some((k) => sent.some((x) => x.kind === k));
  const blocked =
    // Tapped after their last message: no need to wait. They wrote after the tap: not in the middle of a chat.
    (first && marked > last ? now - last >= WINDOW_END : !windowOpen(last, now)) ||
    now - marked < AFTER_TAP ||
    hour < DAY_START ||
    hour >= DAY_END ||
    allTitles.some((t) => /^WhatsApp: Opted out/i.test(t)) ||
    (!first &&
      (sent.filter((x) => now - x.at < 24 * HOUR).length >= MAX_PER_DAY || sent.some((x) => now - x.at < GAP_BETWEEN)));
  const newest = recent.filter((n) => /^WhatsApp: "/.test(n.title)).sort((a, b) => b.at - a.at)[0];
  const said = (newest && saidIn(newest.title)) || "";
  const problem = detectIntent({ type: "text" }, said) === "support";

  if (s === LEAD_STATUS.WON) {
    if (sent.some((x) => x.kind === "won")) return null; // the thank-you already has the referral offer
    return blocked || problem ? null : { kind: "won", customer: true };
  }
  if (blocked || problem) return null;
  // They asked for a call or visit after the team set the status: the team has it.
  if (recent.some((n) => /^Bot – team @/.test(n.title) && n.at > marked)) return null;
  const had = steps.filter((k) => sent.some((x) => x.kind === k));
  // Said no to one of these messages: stop.
  if (had.length && /\b(no|not|nahi|nahin|nhi|mat)\b|नहीं|नही/i.test(said) && sent.some((x) => steps.includes(x.kind) && x.at < last)) return null;

  const since = now - Math.max(last, marked);
  const nextMorning = now + (24 - hour + DAY_START + 0.5) * HOUR;
  const closing = now - last >= OFFER_AFTER || (hour >= DAY_END - 1.5 && nextMorning - last > WINDOW_END && since >= 6 * HOUR);
  const step = closing && had.length ? 2 : since >= SECOND_AFTER && had.length ? 1 : !had.length ? 0 : -1;
  const kind = steps[step];
  // Never an earlier message after a later one, and never the same one twice.
  if (!kind || steps.slice(step).some((k) => sent.some((x) => x.kind === k))) return null;
  return { kind };
}

/**
 * The first message of a status, right after the tap on /zohoupdate (once the few seconds for Undo are over) instead of
 * at the next run of the timer. Free inside the 24 hours, else paid. null = nothing to send now; the timer then follows
 * its own rules (night, limits …).
 */
export function planRightAfterTap(recent: TimedNote[], allTitles: string[], status: string | null | undefined, now = Date.now()): { kind: StatusKind; paid: boolean } | null {
  const s = (status || "").trim();
  const steps = STATUS_STEPS[s];
  const marked = steps ? tappedAt(allTitles, s) : null;
  const hour = istHour(now);
  if (!steps || marked === null || now - marked > HOUR || hour < DAY_START || hour >= DAY_END) return null;
  if (allTitles.some((t) => /^WhatsApp: Opted out/i.test(t))) return null;
  const titles = withoutFailed(allTitles);
  if (gotStatusMessage(titles, steps)) return null;
  const last = lastInboundAt(recent);
  const kind = steps[0] as StatusKind;
  if (last === null || now - last >= 24 * HOUR) {
    // A refused paid message has to wait; a free one (below) is never held back by that.
    const waiting = allTitles.some((t) => t.match(FAILED)?.[2] === kind && now - Date.parse(t.match(FAILED)![1]) < PAID_RETRY);
    return waiting || gotBackup(allTitles, kind) ? null : { kind, paid: true };
  }
  if (now - last >= WINDOW_END) return null;
  const newest = recent.filter((n) => /^WhatsApp: "/.test(n.title)).sort((a, b) => b.at - a.at)[0];
  if (detectIntent({ type: "text" }, (newest && saidIn(newest.title)) || "") === "support") return null;
  if (recent.some((n) => /^Bot – team @/.test(n.title) && n.at > marked)) return null;
  return { kind, paid: false };
}

function nextNudge(recent: TimedNote[], allTitles: string[], status: string | null | undefined, now: number): Nudge | null {
  const last = lastInboundAt(recent);
  if (last === null || !windowOpen(last, now)) return null;
  const hour = istHour(now);
  if (hour < DAY_START || hour >= DAY_END) return null;
  if (allTitles.some((t) => /^WhatsApp: Opted out/i.test(t))) return null;
  if (NO_FOLLOWUP_STATUSES.includes((status || "").trim().toLowerCase())) return null;
  // The team is handling a confirmed request (visit or call, after the customer's tap), so stay quiet.
  if (recent.some((n) => /^Bot – team @/.test(n.title))) return null;
  // We asked "Shall we book a FREE visit?" and they have not tapped "Yes, book visit" yet.
  const visitUnfinished = Boolean(stateFromNotes(allTitles, now).askArea);
  if (recent.some((n) => /^Website (Site Visit Booked|Lead:)/i.test(n.title) && n.at > last)) return null;

  const sent = allTitles.flatMap((t) => {
    const m = t.match(/^Bot – nudge @(\S+) \| (first|8h|evening|16h|offer|last|visit[123]|ni[12]|won)\b/);
    const at = m ? Date.parse(m[1]) : NaN;
    return m && Number.isFinite(at) ? [{ at, kind: m[2] as NudgeKind }] : [];
  });
  // At most three in any 24 hours, with a few hours between them.
  const today = sent.filter((s) => now - s.at < 24 * HOUR);
  if (today.length >= MAX_PER_DAY || today.some((s) => now - s.at < GAP_BETWEEN)) return null;

  const quiet = now - last;
  const step = allTitles.map(parseStep).filter((s) => s !== null).sort((a, b) => b!.at - a!.at)[0] || null;
  const referred = step?.kind === "done";
  if (referred && step!.at >= last - 5 * MIN) return null; // just finished a referral and was thanked

  // Highest message already sent since they last wrote; earlier ones are never sent after it.
  const done = Math.max(0, ...sent.filter((s) => s.at > last).map((s) => RANK[s.kind]));

  const newest = recent.filter((n) => /^WhatsApp: "/.test(n.title)).sort((a, b) => b.at - a.at)[0];
  const said = (newest && saidIn(newest.title)) || "";
  const lastIntent = detectIntent({ type: "text" }, said);
  // A customer with a broken system must not get any sales message, the offer included.
  if (lastIntent === "support") return null;

  // The last one goes out late in the window; earlier (in the evening) if the window would close before the morning.
  const nextMorning = now + (24 - hour + DAY_START + 0.5) * HOUR;
  const lastChance = hour >= DAY_END - 1.5 && nextMorning - last > WINDOW_END && quiet >= 6 * HOUR;
  if ((quiet >= OFFER_AFTER || lastChance) && done < 4) {
    return { kind: referred || sent.some((s) => s.kind === "offer") ? "last" : "offer" };
  }

  // "Thanks" / "ok" ended the chat politely: only the last message above, no reminders before it.
  if ((/^\[reaction/.test(said) || lastIntent === "thanks") && !visitUnfinished) return null;

  // What they were in the middle of, if anything.
  const unfinished: Nudge | null =
    step && (step.kind === "ask name" || step.kind === "ask phone") && now - step.at < 24 * HOUR
      ? { kind: "first", referral: { step: step.kind, friend: step.friend } }
      : visitUnfinished
        ? { kind: "first", topic: "visit" }
        : lastIntent === "price" || lastIntent === "emi"
        ? { kind: "first", topic: lastIntent }
        : null;

  if (quiet >= THIRD_AFTER) return done < 3 ? { kind: "16h" } : null;
  // Wrote this morning and still quiet: one message in the evening, when people are home.
  const wroteAt = istHour(last);
  if (hour >= EVENING_START && hour < EVENING_END && quiet < 12 * HOUR && wroteAt >= 9 && wroteAt <= 12) {
    return done < 2 && !unfinished?.referral ? { kind: "evening", ...(visitUnfinished ? { topic: "visit" as const } : {}) } : null;
  }
  // No 8-hour message (owner, 15 Dec 2026). Wrote in the evening, nothing sent at night: the 2-hour one goes in the morning.
  if (done >= 1 || quiet < (looksInterested(recent) ? FIRST_AFTER_INTERESTED : FIRST_AFTER)) return null;
  return unfinished || { kind: "first" };
}
