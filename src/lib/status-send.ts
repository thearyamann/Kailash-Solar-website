import { backupAllowed, backupFailedTitle, backupTitle, failedBefore, notSentTitle, nudgeNoteTitle, planRightAfterTap, type Nudge, type StatusKind } from "@/lib/engage";
import { istNowString, toWhatsappNumber } from "@/lib/env";
import { teamWhatsappNumber } from "@/lib/whatsapp";
import { paidReady, sendBackup, sendNudge, sendPaid, stateFromNotes } from "@/lib/whatsapp-bot";
import { addNoteToZohoLead, fetchLeadNotesFull, getZohoLead } from "@/lib/zoho";
import { withOutbox } from "@/lib/outbox";

/** Sends one paid message. Noted before sending, so it can never go out twice; a refusal is noted as "not sent". */
export async function sendPaidNoted(leadId: string, phone: string, kind: StatusKind): Promise<{ ok: boolean; error?: string }> {
  const iso = new Date().toISOString();
  if (!(await addNoteToZohoLead(leadId, nudgeNoteTitle(kind, iso), `PAID WhatsApp message (${kind}) on ${istNowString()}: the free 24 hours were closed.`))) {
    return { ok: false, error: "Zoho did not save the note" };
  }
  const sent = await withOutbox(phone, leadId, () => sendPaid(phone, kind, `paid|${leadId}|${kind}|${iso}`));
  if (!sent.ok) await addNoteToZohoLead(leadId, notSentTitle(kind, iso), `WhatsApp refused the message: ${sent.error}`).catch(() => false);
  return sent;
}

/** The same for a free message. */
export async function sendFreeNoted(leadId: string, phone: string, titles: string[], nudge: Nudge): Promise<{ ok: boolean; error?: string }> {
  const iso = new Date().toISOString();
  if (!(await addNoteToZohoLead(leadId, nudgeNoteTitle(nudge.kind, iso), `Free automatic follow-up (${nudge.kind}) on ${istNowString()}.`))) {
    return { ok: false, error: "Zoho did not save the note" };
  }
  const sent = await withOutbox(phone, leadId, () =>
    sendNudge(phone, stateFromNotes(titles).lang || "hg", nudge, `free|${leadId}|${nudge.kind}|${iso}`, !failedBefore(titles, nudge.kind))
  );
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

/**
 * Meta's delivery status says a follow-up was NOT delivered. It is noted (so it is tried again later), and if WhatsApp
 * blocked a paid marketing message, the short utility message goes out at once instead.
 */
export async function handleNotDelivered(callback: string, reason: string): Promise<void> {
  const [tag, leadId, kind, iso] = callback.split("|");
  if (!/^\d+$/.test(leadId || "") || !kind || !iso) return;
  if (tag === "backup") {
    await addNoteToZohoLead(leadId, backupFailedTitle(kind, iso), `WhatsApp could not deliver the short message: ${reason}`).catch(() => false);
    return;
  }
  if (tag !== "paid" && tag !== "free") return;
  await addNoteToZohoLead(leadId, notSentTitle(kind, iso), `WhatsApp could not deliver it: ${reason}`).catch(() => false);
  if (tag !== "paid") return;
  const [lead, notes] = await Promise.all([getZohoLead(leadId), fetchLeadNotesFull(leadId)]);
  const phone = toWhatsappNumber(lead?.Phone || lead?.Mobile);
  const now = Date.now();
  if (!lead || !phone || !backupAllowed(notes.filter((n) => now - n.at < 24 * 3600_000), notes.map((n) => n.title), lead.Lead_Status, kind, now)) return;
  const at = new Date().toISOString();
  const sent = await sendBackup(phone, kind, lead.Full_Name || "", `backup|${leadId}|${kind}|${at}`);
  if (!sent) return; // not approved: the full message is tried again after 24 hours
  if (sent.ok) await addNoteToZohoLead(leadId, backupTitle(kind, at), `WhatsApp blocked the marketing message, so the short utility message was sent on ${istNowString()}.`).catch(() => false);
  else console.error(`[Backup] ${kind} to +${phone} failed: ${sent.error}`);
}
