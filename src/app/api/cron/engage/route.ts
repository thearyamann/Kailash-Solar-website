import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { lastInboundAt, notSentTitle, nudgeNoteTitle, planNudge, planPaid, TAP_VALID, windowOpen, type TimedNote } from "@/lib/engage";
import { istNowString, readEnv, toWhatsappNumber } from "@/lib/env";
import { hasWhatsappCredentials, teamWhatsappNumber } from "@/lib/whatsapp";
import { paidReady, rememberLang, sendNudge, sendPaid, stateFromNotes } from "@/lib/whatsapp-bot";
import { addNoteToZohoLead, fetchLeadNoteTitles, fetchRecentLeadNotes, getZohoLead, hasZohoCredentials } from "@/lib/zoho";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** false = only the test phones below get these follow-ups (owner checks them first); true = every customer. */
const LIVE_FOR_EVERYONE: boolean = true; // owner: "make it live", 14 Dec 2026
/** SHA-256 of the test phones (91XXXXXXXXXX): only the owner (owner's choice, 14 Dec). */
const TEST_PHONES = [
  "e3b896f31f04cd214e0664d052b185fc7ce16d1f0a8a4f9333ea06c70fe40e0e",
];
const MAX_PER_RUN = 25;

const isTestPhone = (phone: string) => TEST_PHONES.includes(createHash("sha256").update(phone).digest("hex"));

/**
 * Every 15 minutes, 8 AM – 11 PM India time (vercel.json "schedules"): free follow-ups to customers who went quiet
 * inside WhatsApp's 24-hour window. Rules: src/lib/engage.ts. Needs Authorization: Bearer CRON_SECRET.
 */
export async function GET(request: NextRequest) {
  const secret = readEnv("CRON_SECRET");
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new NextResponse("Unauthorized", { status: 401 });
  if (!hasZohoCredentials() || !hasWhatsappCredentials()) return NextResponse.json({ ok: false, error: "not configured" });

  const now = Date.now();
  const byLead = new Map<string, TimedNote[]>();
  for (const n of await fetchRecentLeadNotes(new Date(now - TAP_VALID))) {
    byLead.set(n.leadId, [...(byLead.get(n.leadId) || []), { title: n.title, at: new Date(n.createdTime).getTime() }]);
  }

  const result = { chats: byLead.size, sent: 0, paid: 0, failed: 0, notTestPhone: 0, kinds: {} as Record<string, number> };
  for (const [leadId, notes] of Array.from(byLead)) {
    const recent = notes.filter((n) => now - n.at < 24 * 3600_000);
    if (result.sent + result.paid + result.failed >= MAX_PER_RUN) break;
    const last = lastInboundAt(recent);
    const tapped = notes.some((n) => /^Team update @/.test(n.title)); // a status set on /zohoupdate
    if (!tapped && (last === null || !windowOpen(last, now))) continue;
    try {
      const [lead, titles] = await Promise.all([getZohoLead(leadId), fetchLeadNoteTitles(leadId)]);
      // No titles = Zoho didn't answer: we can't see "stop" or earlier follow-ups, so don't send.
      if (!lead || !titles.length) continue;
      const nudge = planNudge(recent, titles, lead.Lead_Status, now);
      const paid = nudge ? null : planPaid(recent, titles, lead.Lead_Status, now);
      if (!nudge && !paid) continue;
      const phone = toWhatsappNumber(lead.Phone || lead.Mobile);
      if (!phone || phone === teamWhatsappNumber()) continue;
      if (!LIVE_FOR_EVERYONE && !isTestPhone(phone)) {
        result.notTestPhone++;
        continue;
      }
      if (paid) {
        // Not approved by Meta (yet): try again on the next runs, as long as the tap is less than a day old.
        if (!(await paidReady(paid))) continue;
        const iso = new Date().toISOString();
        if (!(await addNoteToZohoLead(leadId, nudgeNoteTitle(paid, iso), `PAID WhatsApp message (${paid}) on ${istNowString()}: the free 24 hours were closed.`))) continue;
        const sent = await sendPaid(phone, paid, `paid|${leadId}|${paid}|${iso}`);
        if (sent.ok) result.paid++;
        else {
          result.failed++;
          console.error(`[Engage] paid ${paid} to +${phone} failed: ${sent.error}`);
          await addNoteToZohoLead(leadId, notSentTitle(paid, iso), `WhatsApp refused the message: ${sent.error}`).catch(() => false);
        }
        continue;
      }
      if (!nudge) continue;
      // Noted before sending: if anything fails halfway, the customer gets nothing rather than the same message twice.
      const iso = new Date().toISOString();
      const noted = await addNoteToZohoLead(leadId, nudgeNoteTitle(nudge.kind, iso), `Free automatic follow-up (${nudge.kind}) on ${istNowString()}.`);
      if (!noted) continue;
      const known = stateFromNotes(titles).lang;
      const sent = await sendNudge(phone, known || "hg", nudge);
      if (!known && nudge.topic !== "visit") await rememberLang(phone, leadId, "hg");
      if (!sent.ok) {
        result.failed++;
        console.error(`[Engage] ${nudge.kind} to +${phone} failed: ${sent.error}`);
        await addNoteToZohoLead(leadId, notSentTitle(nudge.kind, iso), `WhatsApp refused the message: ${sent.error}`).catch(() => false);
      } else {
        result.sent++;
        result.kinds[nudge.kind] = (result.kinds[nudge.kind] || 0) + 1;
      }
    } catch (err) {
      result.failed++;
      console.error("[Engage] lead", leadId, err);
    }
  }
  console.log("[Engage]", JSON.stringify(result));
  return NextResponse.json({ ok: true, ...result });
}
