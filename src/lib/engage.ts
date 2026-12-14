/**
 * Free automatic follow-ups on WhatsApp (owner's request, 14 Dec 2026).
 *
 * After a customer writes to us, WhatsApp allows normal messages for 24 hours (free up to 1,000 a month per number).
 * If they go quiet, we send at most two:
 *   "first" 2 hours later – or 1 hour if they look interested: don't miss the subsidy (or: your referral isn't finished)
 *   "offer" near the end of the 24 hours: the ₹3,000 Refer & Earn offer with its image, once per customer, ever
 * Any new message from the customer restarts the clock.
 *
 * Never sent at night, after "stop", when the team is already handling a request, or outside the 24 hours
 * (templates, which cost money, are never used here).
 *
 * This file only decides (no network). State = note titles on the customer's Zoho lead:
 *   'WhatsApp: "…"' / "Referral – ask …"   the customer wrote (the note's creation time is used)
 *   "Bot – team @<ISO> | <intent>"         a request was passed to the team
 *   "Bot – nudge @<ISO> | first|offer"      one of these follow-ups was sent
 */
import { NO_FOLLOWUP_STATUSES } from "@/lib/lead-status";
import { parseStep } from "@/lib/referral-flow";
import { detectIntent, stateFromNotes, type Intent } from "@/lib/whatsapp-bot";

export type NudgeKind = "first" | "offer";
/** What they were in the middle of, so the follow-up continues exactly there (owner's rule). */
export type Topic = "visit" | "price" | "emi";
export type Nudge = { kind: NudgeKind; topic?: Topic; referral?: { step: "ask name" | "ask phone"; friend?: string } };
export type TimedNote = { title: string; at: number };

const MIN = 60_000;
const HOUR = 60 * MIN;
const FIRST_AFTER = 2 * HOUR;
/** Sooner for people who look interested (see looksInterested). */
const FIRST_AFTER_INTERESTED = 1 * HOUR;
const ENGAGED_MESSAGES = 3;
const INTEREST_INTENTS: Intent[] = ["price", "emi", "refer", "visit", "interested", "call"];
const OFFER_AFTER = 20 * HOUR;
/** Safety margin before WhatsApp closes the 24-hour window. */
const WINDOW_END = 23.5 * HOUR;
const GAP_BETWEEN = 3 * HOUR;
/** India time, 24h clock. The timer itself also only runs in these hours. */
const DAY_START = 9;
const DAY_END = 20;

/** Requests where the customer was told "our team will call you": the team takes over, the bot stays quiet. */
export const TEAM_INTENTS: Intent[] = ["visit", "area", "call", "interested", "voice", "media", "location", "unknown"];

export const teamNoteTitle = (intent: Intent) => `Bot – team @${new Date().toISOString()} | ${intent}`;
export const nudgeNoteTitle = (kind: NudgeKind) => `Bot – nudge @${new Date().toISOString()} | ${kind}`;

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
  const last = lastInboundAt(recent);
  if (last === null || !windowOpen(last, now)) return null;
  const hour = istHour(now);
  if (hour < DAY_START || hour >= DAY_END) return null;
  if (allTitles.some((t) => /^WhatsApp: Opted out/i.test(t))) return null;
  if (NO_FOLLOWUP_STATUSES.includes((status || "").trim().toLowerCase())) return null;
  // The team is handling a request, so stay quiet – except a visit booking left half-way (no area / PIN yet).
  const teamNotes = recent.filter((n) => /^Bot – team @/.test(n.title)).sort((a, b) => b.at - a.at);
  const visitUnfinished =
    teamNotes.length > 0 && teamNotes.every((n) => / \| visit$/.test(n.title)) && Boolean(stateFromNotes(allTitles, now).askArea);
  if (teamNotes.length && !visitUnfinished) return null;
  if (recent.some((n) => /^Website (Site Visit Booked|Lead:)/i.test(n.title) && n.at > last)) return null;

  const sent = allTitles.flatMap((t) => {
    const m = t.match(/^Bot – nudge @(\S+) \| (first|offer)/);
    const at = m ? Date.parse(m[1]) : NaN;
    return m && Number.isFinite(at) ? [{ at, kind: m[2] as NudgeKind }] : [];
  });
  // At most two in any 24 hours, with a few hours between them.
  const today = sent.filter((s) => now - s.at < 24 * HOUR);
  if (today.length >= 2 || today.some((s) => now - s.at < GAP_BETWEEN)) return null;

  const quiet = now - last;
  if (visitUnfinished) return today.some((s) => s.kind === "first") ? null : { kind: "first", topic: "visit" };
  const step = allTitles.map(parseStep).filter((s) => s !== null).sort((a, b) => b!.at - a!.at)[0] || null;
  const referred = step?.kind === "done";

  // The offer goes out late in the window; earlier (in the evening) if the window would close before the next morning.
  const nextMorning = now + (24 - hour + DAY_START + 0.5) * HOUR;
  const lastChance = hour >= 18.5 && nextMorning - last > WINDOW_END && quiet >= 6 * HOUR;
  const offerDue = quiet >= OFFER_AFTER || lastChance;
  if (offerDue && !referred && !sent.some((s) => s.kind === "offer")) return { kind: "offer" };

  if (quiet < (looksInterested(recent) ? FIRST_AFTER_INTERESTED : FIRST_AFTER)) return null;
  if (today.some((s) => s.kind === "first")) return null;
  if (referred && step!.at >= last - 5 * MIN) return null; // just finished a referral and was thanked
  if (step && (step.kind === "ask name" || step.kind === "ask phone") && now - step.at < 24 * HOUR) {
    return { kind: "first", referral: { step: step.kind, friend: step.friend } };
  }
  // "Thanks" / "ok" ended the chat politely: no "anything else?" an hour later.
  const newest = recent.filter((n) => /^WhatsApp: "/.test(n.title)).sort((a, b) => b.at - a.at)[0];
  const said = (newest && saidIn(newest.title)) || "";
  const lastIntent = detectIntent({ type: "text" }, said);
  if (/^\[reaction/.test(said) || lastIntent === "thanks") return null;
  return lastIntent === "price" || lastIntent === "emi" ? { kind: "first", topic: lastIntent } : { kind: "first" };
}
