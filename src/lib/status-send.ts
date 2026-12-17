import { notSentTitle, nudgeNoteTitle, planRightAfterTap, type Nudge, type StatusKind } from "@/lib/engage";
import { istNowString, toWhatsappNumber } from "@/lib/env";
import { teamWhatsappNumber } from "@/lib/whatsapp";
import { paidReady, sendNudge, sendPaid, stateFromNotes } from "@/lib/whatsapp-bot";
import { addNoteToZohoLead, fetchLeadNotesFull, getZohoLead } from "@/lib/zoho";

/** Sends one paid message. Noted before sending, so it can never go out twice; a refusal is noted as "not sent". */
export async function sendPaidNoted(leadId: string, phone: string, kind: StatusKind): Promise<{ ok: boolean; error?: string }> {
  const iso = new Date().toISOString();
  if (!(await addNoteToZohoLead(leadId, nudgeNoteTitle(kind, iso), `PAID WhatsApp message (${kind}) on ${istNowString()}: the free 24 hours were closed.`))) {
    return { ok: false, error: "Zoho did not save the note" };
  }
  const sent = await sendPaid(phone, kind, `paid|${leadId}|${kind}|${iso}`);
  if (!sent.ok) await addNoteToZohoLead(leadId, notSentTitle(kind, iso), `WhatsApp refused the message: ${sent.error}`).catch(() => false);
  return sent;
}

/** The same for a free message. */
export async function sendFreeNoted(leadId: string, phone: string, titles: string[], nudge: Nudge): Promise<{ ok: boolean; error?: string }> {
  const iso = new Date().toISOString();
  if (!(await addNoteToZohoLead(leadId, nudgeNoteTitle(nudge.kind, iso), `Free automatic follow-up (${nudge.kind}) on ${istNowString()}.`))) {
    return { ok: false, error: "Zoho did not save the note" };
  }
  const sent = await sendNudge(phone, stateFromNotes(titles).lang || "hg", nudge);
  if (!sent.ok) await addNoteToZohoLead(leadId, notSentTitle(nudge.kind, iso), `WhatsApp refused the message: ${sent.error}`).catch(() => false);
  return sent;
}

/** The page calls this a few seconds after the tap (when Undo is no longer offered). */
export async function sendRightAfterTap(leadId: string): Promise<"free" | "paid" | null> {
  const [lead, notes] = await Promise.all([getZohoLead(leadId), fetchLeadNotesFull(leadId)]);
  const phone = toWhatsappNumber(lead?.Phone || lead?.Mobile);
  if (!lead || !phone || phone === teamWhatsappNumber()) return null;
  const now = Date.now();
  const titles = notes.map((n) => n.title);
  const plan = planRightAfterTap(notes.filter((n) => now - n.at < 24 * 3600_000), titles, lead.Lead_Status, now);
  if (!plan || (plan.paid && !(await paidReady(plan.kind)))) return null;
  const sent = plan.paid
    ? await sendPaidNoted(leadId, phone, plan.kind)
    : await sendFreeNoted(leadId, phone, titles, { kind: plan.kind, ...(plan.kind === "won" ? { customer: true } : {}) });
  if (!sent.ok) console.error(`[zohoupdate] ${plan.kind} to +${phone} failed: ${sent.error}`);
  return sent.ok ? (plan.paid ? "paid" : "free") : null;
}
