import { AsyncLocalStorage } from "node:async_hooks";
import { toWhatsappNumber } from "@/lib/env";
import { addNoteToZohoLead, findZohoLeadByPhone } from "@/lib/zoho";

/**
 * Copy of what WhatsApp messages we send to one customer, for the team inbox (/dashboard/inbox).
 * `withOutbox` wraps one piece of work (an incoming message, one follow-up); every message `sendWhatsapp` sends to that
 * customer during it is collected, and afterwards ONE Zoho note "Bot – sent @<ISO>" keeps the exact texts:
 *   @<ISO of the send>\n<text>  (several messages separated by OUTBOX_SPLIT)
 * Nothing else reads this note, so it never changes what the bot or the follow-ups do.
 */

type Sent = { to: string; text: string; at: number };
type Box = { phone: string; leadId: string | null; sent: Sent[] };

const store = new AsyncLocalStorage<Box>();

export const OUTBOX_TITLE = /^Bot – sent @/;
export const OUTBOX_SPLIT = "\n⸻\n";

/** The lead is often found only half-way through the work (webhook): tell the outbox once it is known. */
export function setOutboxLead(leadId: string | null | undefined): void {
  const box = store.getStore();
  if (box && leadId) box.leadId = leadId;
}

/** Called by sendWhatsapp after Meta accepted a message. */
export function recordSent(to: string, payload: Record<string, any>): void {
  const box = store.getStore();
  if (box) box.sent.push({ to, text: describe(payload), at: Date.now() });
}

/** What the customer sees, as plain text (buttons in [brackets]). */
export function describe(p: Record<string, any>): string {
  if (p.type === "text") return String(p.text?.body || "");
  if (p.type === "template") return `[Template message: ${p.template?.name || "?"}]`;
  if (p.type === "interactive") {
    const i = p.interactive || {};
    const picture = i.header?.type === "image" ? "[Picture]\n" : "";
    const body = String(i.body?.text || "");
    const footer = i.footer?.text ? `\n${i.footer.text}` : "";
    let taps = "";
    if (i.type === "button") taps = (i.action?.buttons || []).map((b: any) => `[${b.reply?.title}]`).join(" ");
    else if (i.type === "cta_url") taps = `[${i.action?.parameters?.display_text} ↗]`;
    else if (i.type === "list") {
      const rows = (i.action?.sections || []).flatMap((s: any) => s.rows || []).map((r: any) => r.title);
      taps = `[${i.action?.button}: ${rows.join(" · ")}]`;
    }
    return `${picture}${body}${footer}${taps ? `\n${taps}` : ""}`;
  }
  return `[${p.type || "message"}]`;
}

export async function withOutbox<T>(phone: string, leadId: string | null, work: () => Promise<T>): Promise<T> {
  const box: Box = { phone: toWhatsappNumber(phone) || phone, leadId, sent: [] };
  try {
    return await store.run(box, work);
  } finally {
    await flush(box).catch((err) => console.error("[Outbox] not saved:", err));
  }
}

async function flush(box: Box): Promise<void> {
  const mine = box.sent.filter((s) => s.to === box.phone);
  if (!mine.length) return;
  const leadId = box.leadId || (await findZohoLeadByPhone(box.phone))?.id;
  if (!leadId) return;
  const content = mine.map((s) => `@${new Date(s.at).toISOString()}\n${s.text}`).join(OUTBOX_SPLIT).slice(0, 30000);
  await addNoteToZohoLead(leadId, `Bot – sent @${new Date(mine[0].at).toISOString()}`, content);
}

/** The messages kept in one "Bot – sent" note. */
export function parseOutbox(content: string, fallbackAt: number): { at: number; text: string }[] {
  return content
    .split(OUTBOX_SPLIT)
    .map((part) => {
      const m = part.match(/^@(\S+)\n([\s\S]*)$/);
      const at = m ? new Date(m[1]).getTime() : NaN;
      return { at: Number.isFinite(at) ? at : fallbackAt, text: (m ? m[2] : part).trim() };
    })
    .filter((x) => x.text);
}
