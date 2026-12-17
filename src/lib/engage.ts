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
 *   "Bot – nudge @<ISO> | first|8h|evening|16h|offer|last"      one of these follow-ups was sent
 */
import { LEAD_STATUS, NO_FOLLOWUP_STATUSES } from "@/lib/lead-status";
import { emailedWithin } from "@/lib/lead-email";
import { parseStep } from "@/lib/referral-flow";
import { detectIntent, stateFromNotes, type Intent } from "@/lib/whatsapp-bot";

export type NudgeKind = "first" | "8h" | "evening" | "16h" | "offer" | "last";
const RANK: Record<NudgeKind, number> = { first: 1, "8h": 2, evening: 2, "16h": 3, offer: 4, last: 4 };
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
export const TEAM_INTENTS: Intent[] = ["visit_yes", "area", "call", "location", "visit_again", "call_again"];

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
  // Our customers (status "Won") get no sales messages, only the referral offer, once.
  const isCustomer = (status || "").trim() === LEAD_STATUS.WON;
  const nudge = nextNudge(recent, allTitles, isCustomer ? null : status, now);
  if (isCustomer) return nudge?.kind === "offer" ? { kind: "offer", customer: true } : null;
  // The team spoke to them and marked "Call later": the request is no longer waiting, so normal follow-ups go on.
  if ((status || "").trim() === LEAD_STATUS.CALL_BACK) return nudge;
  // Already booked or asked for a call (website form or a tap): never "book now" again while the team has the request.
  // Only a half-finished referral is still continued.
  const requested = emailedWithin(allTitles, now) || recent.some((n) => /^Website (Site Visit Booked|Lead:)/i.test(n.title));
  return nudge && requested && !nudge.referral ? null : nudge;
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
    const m = t.match(/^Bot – nudge @(\S+) \| (first|8h|evening|16h|offer|last)/);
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
