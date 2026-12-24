import { addNoteToZohoLead, fetchLeadNotesFull, findZohoLeadByPhone } from "@/lib/zoho";

/**
 * Meta campaign messages (WhatsApp Manager / Business Suite "Messaging campaigns") are sent by Meta, not by our code,
 * and Meta only shows totals there. Their delivery statuses still reach our webhook, so each one is saved on the
 * customer in Zoho (owner, 24 Dec 2026): "Campaign – delivered / read / not delivered". The team page (/zohoupdate)
 * shows the latest one on the customer's card.
 *
 * Every message OUR code sends carries biz_opaque_callback_data (src/lib/whatsapp.ts adds "ks" when nothing else is
 * set), so a status WITHOUT it belongs to a message Meta's campaign tool sent.
 */

export const OUR_CALLBACK = "ks";
export const CAMPAIGN_TITLE = /^Campaign – (delivered|read|not delivered) @(\S+)(?: \| (.*))?$/;

/** Short, plain reason for the team (Meta's own words are kept in the note text). */
export function notDeliveredReason(code: number | undefined, title = ""): string {
  switch (code) {
    case 131049:
      return "WhatsApp limit – try again later";
    case 130472:
      return "Held back by Meta (test group)";
    case 131026:
      return "Not on WhatsApp / cannot receive";
    case 131050:
      return "They stopped marketing messages";
    case 131047:
      return "24-hour window closed";
    case 131021:
      return "Same number as ours";
    default:
      return (title || `Error ${code ?? ""}`).trim().slice(0, 60);
  }
}

/** True for a status of a message our code did not send (a Meta campaign message). */
export function isCampaignStatus(status: any): boolean {
  return !status?.biz_opaque_callback_data && ["delivered", "read", "failed"].includes(status?.status);
}

/** Saves one campaign status on the customer's Zoho lead. Customers who are not in Zoho are only logged. */
export async function saveCampaignStatus(status: any): Promise<void> {
  const phone = String(status.recipient_id || "");
  const at = new Date((Number(status.timestamp) || Date.now() / 1000) * 1000).toISOString();
  const e = status.errors?.[0];
  const code = typeof e?.code === "number" ? e.code : Number(e?.code) || undefined;
  const kind = status.status === "failed" ? "not delivered" : status.status;
  const reason = status.status === "failed" ? notDeliveredReason(code, e?.title) : "";
  const lead = await findZohoLeadByPhone(phone).catch(() => null);
  if (!lead?.id) {
    console.log(`[Campaign] ${kind} +${phone}${reason ? ` (${reason})` : ""} – not in Zoho`);
    return;
  }
  // "Read" only for a message already saved as a campaign message (a bot message sent before every send carried our
  // callback data must not show up as a campaign message when it is read later).
  if (status.status === "read" && status.id) {
    const notes = await fetchLeadNotesFull(lead.id).catch(() => []);
    if (!notes.some((n) => CAMPAIGN_TITLE.test(n.title) && n.content.includes(String(status.id)))) return;
  }
  const title = `Campaign – ${kind} @${at}${reason ? ` | ${reason}` : ""}`.slice(0, 120);
  const text = [
    `WhatsApp campaign message ${kind} (${status.id || "?"}).`,
    e ? `Meta: ${code ?? ""} ${e.title || ""} ${e.error_data?.details || ""}`.trim() : "",
  ]
    .filter(Boolean)
    .join("\n");
  const ok = await addNoteToZohoLead(lead.id, title, text);
  console.log(`[Campaign] ${kind} +${phone} → lead ${lead.id}${ok ? "" : " (Zoho note NOT saved)"}`);
}

/** Latest campaign state per lead from note titles (newest wins; "read" beats a later "delivered" of the same day). */
export function campaignStateFromTitles(titles: { title: string; at: number }[]): string | null {
  const rank: Record<string, number> = { "not delivered": 1, delivered: 2, read: 3 };
  let best: { kind: string; at: number; reason: string } | null = null;
  for (const t of titles) {
    const m = t.title.match(CAMPAIGN_TITLE);
    if (!m) continue;
    const cur = { kind: m[1], at: Date.parse(m[2]) || t.at, reason: m[3] || "" };
    // Delivered and read of one message arrive minutes apart: read is the more useful one.
    if (!best || cur.at > best.at + 6 * 3600_000 || (Math.abs(cur.at - best.at) <= 6 * 3600_000 && rank[cur.kind] > rank[best.kind])) best = cur;
  }
  if (!best) return null;
  return best.kind === "not delivered" ? `Not delivered: ${best.reason || "reason unknown"}` : best.kind === "read" ? "Read" : "Delivered";
}
