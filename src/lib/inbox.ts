import type { FullNote } from "@/lib/zoho";
import { OUTBOX_TITLE, parseOutbox } from "@/lib/outbox";

/**
 * Team inbox (GET/POST /dashboard/inbox): WhatsApp chats of the bot number, read from the Zoho notes the
 * webhook writes, plus a reply box. Flat website theme (navy / orange / grey, no shadows – owner's rules).
 */

const NAVY = "#133B76";
const ORANGE = "#E8850F";
const INK = "#191E29";
const MUTED = "#677080";
const LINE = "#E3E7EC";
const SOFT = "#F3F5F7";
const DAY = 24 * 3600_000;

export const esc = (v: unknown) =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A customer message, a message the bot sent ("auto"), a reply typed by the team, or a small event line ("bot":
 * team emailed, follow-up sent …).
 */
export type ChatLine = { at: number; who: "customer" | "auto" | "team" | "bot"; text: string };

const isCustomer = (title: string) => /^WhatsApp: (?!Opted out)/i.test(title);

/** The full text the customer sent, from the note body ("Message: … Sender: …"). */
function customerText(n: FullNote): string {
  const m = n.content.match(/Message:\s*([\s\S]*?)\s*(?:\nSender:|$)/);
  return (m?.[1] || n.title.replace(/^WhatsApp:\s*/, "").replace(/^"|"$/g, "")).trim();
}

export const TEAM_REPLY_TITLE = (iso: string) => `Bot – team @${iso} | reply`;

/** One note → its chat lines (none for notes the team doesn't need to see). */
export function toLines(n: FullNote): ChatLine[] {
  if (OUTBOX_TITLE.test(n.title)) return parseOutbox(n.content, n.at).map((m) => ({ at: m.at, who: "auto" as const, text: m.text }));
  const one = toLine(n);
  return one ? [one] : [];
}

/** All chat lines of these notes, oldest first. */
export const chatLines = (notes: FullNote[]): ChatLine[] => notes.flatMap(toLines).sort((a, b) => a.at - b.at);

function toLine(n: FullNote): ChatLine | null {
  if (isCustomer(n.title)) return { at: n.at, who: "customer", text: customerText(n) };
  if (/^Bot – team @\S+ \| reply$/.test(n.title)) return { at: n.at, who: "team", text: n.content.replace(/^Team reply:\s*/, "") };
  if (/^WhatsApp: Opted out/.test(n.title)) return { at: n.at, who: "bot", text: "Customer asked to stop messages" };
  if (/^Team comment @/.test(n.title)) return { at: n.at, who: "bot", text: "Team comment: " + n.content };
  if (/^Campaign – /.test(n.title)) return { at: n.at, who: "bot", text: n.title.replace(/ @\S+/, "").replace(" | ", ": ") };
  if (/^Team email @/.test(n.title)) return { at: n.at, who: "bot", text: "Team emailed: " + (n.title.split("| ")[1] || "") };
  if (/^Bot – nudge @/.test(n.title)) return { at: n.at, who: "bot", text: "Automatic follow-up sent (" + (n.title.split("| ")[1] || "") + ")" };
  if (/^Referral – done @/.test(n.title)) return { at: n.at, who: "bot", text: "Referral: " + n.title.split(" | ").slice(2).join(" ") };
  if (/^Website/.test(n.title)) return { at: n.at, who: "bot", text: n.title };
  return null;
}

export type ChatSummary = { leadId: string; name: string; last: ChatLine; lastCustomerAt: number };

/** Chats that had a customer message in the period, newest activity first. */
export function summarize(notes: FullNote[]): ChatSummary[] {
  const by = new Map<string, ChatSummary>();
  for (const n of notes) for (const line of toLines(n)) {
    const cur = by.get(n.leadId);
    const lastCustomerAt = Math.max(cur?.lastCustomerAt || 0, line.who === "customer" ? line.at : 0);
    const last = !cur || line.at > cur.last.at ? line : cur.last;
    by.set(n.leadId, { leadId: n.leadId, name: n.leadName || cur?.name || "Customer", last, lastCustomerAt });
  }
  return Array.from(by.values())
    .filter((c) => c.lastCustomerAt > 0)
    .sort((a, b) => b.last.at - a.last.at);
}

/** Hours left in the free 24-hour reply window (0 when closed). */
export const windowLeft = (lastCustomerAt: number, now = Date.now()) => Math.max(0, (lastCustomerAt + DAY - now) / 3600_000);

const time = (t: number) =>
  new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function windowBadge(left: number): string {
  return left > 0
    ? `<span style="color:#15803d;font-weight:600">Reply open · ${left >= 1 ? Math.floor(left) + "h" : Math.ceil(left * 60) + "m"} left</span>`
    : `<span style="color:${MUTED}">Reply window closed</span>`;
}

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:${SOFT};color:${INK};font-family:Inter,'Segoe UI',Arial,sans-serif}
a{color:${NAVY};text-decoration:none}.wrap{max-width:640px;margin:0 auto;padding:16px}
.card{background:#fff;border:1px solid ${LINE};border-radius:16px}
h1{font-family:Montserrat,Inter,Arial,sans-serif;font-size:22px;margin:4px 0 14px}
.row{display:block;padding:14px 16px;border-top:1px solid ${LINE};color:${INK}}.row:first-child{border-top:0}
.name{font-weight:700;font-size:16px}.muted{color:${MUTED};font-size:13px}
.msg{max-width:85%;padding:10px 12px;border-radius:14px;margin:6px 0;font-size:15px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}
.c{background:#fff;border:1px solid ${LINE}}.t{background:${NAVY};color:#fff;margin-left:auto}
.a{background:#E8EEF7;color:${INK};margin-left:auto}.who{font-size:11px;font-weight:700;opacity:.75;margin-bottom:3px}
.b{background:transparent;color:${MUTED};font-size:12px;text-align:center;max-width:100%;padding:2px}
textarea{width:100%;min-height:110px;padding:12px;border:1px solid ${LINE};border-radius:12px;font:inherit;font-size:15px;background:#fff}
button{background:${NAVY};color:#fff;border:0;border-radius:12px;padding:13px 22px;font-weight:600;font-size:15px;cursor:pointer}
.note{padding:12px 14px;border-radius:12px;margin:0 0 12px;font-size:14px}
</style></head><body><div class="wrap">${body}</div></body></html>`;
}

export function renderList(chats: ChatSummary[], now = Date.now()): string {
  const rows = chats.length
    ? chats
        .map(
          (c) => `<a class="row" href="/dashboard/inbox?lead=${encodeURIComponent(c.leadId)}">
  <div style="display:flex;justify-content:space-between;gap:8px"><span class="name">${esc(c.name)}</span><span class="muted">${esc(time(c.last.at))}</span></div>
  <div class="muted" style="margin:3px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${c.last.who === "team" ? "Team: " : c.last.who === "auto" ? "Bot: " : c.last.who === "bot" ? "· " : ""}${esc(c.last.text.slice(0, 90))}</div>
  <div style="font-size:12px">${windowBadge(windowLeft(c.lastCustomerAt, now))}</div></a>`
        )
        .join("")
    : `<div class="row muted">No WhatsApp chats in the last 7 days.</div>`;
  return page(
    "WhatsApp inbox – Kailash Solar",
    `<h1>WhatsApp inbox</h1><p class="muted" style="margin:-8px 0 14px">Bot number chats, last 7 days · <a href="/dashboard">Dashboard</a></p><div class="card">${rows}</div>`
  );
}

export function renderChat(opts: {
  leadId: string;
  name: string;
  phone: string;
  lines: ChatLine[];
  lastCustomerAt: number;
  status?: { ok: boolean; text: string };
  now?: number;
}): string {
  const now = opts.now ?? Date.now();
  const left = windowLeft(opts.lastCustomerAt, now);
  const local = opts.phone.replace(/\D/g, "").slice(-10);
  const lines = opts.lines
    .map((l) =>
      l.who === "bot"
        ? `<div class="msg b">${esc(l.text)} · ${esc(time(l.at))}</div>`
        : `<div class="msg ${l.who === "team" ? "t" : l.who === "auto" ? "a" : "c"}"><div class="who">${l.who === "team" ? "Team" : l.who === "auto" ? "Bot" : esc(opts.name)}</div>${esc(l.text)}<div style="font-size:11px;opacity:.7;margin-top:4px">${esc(time(l.at))}</div></div>`
    )
    .join("");
  const status = opts.status
    ? `<div class="note" style="background:${opts.status.ok ? "#ecfdf5" : "#fef2f2"};color:${opts.status.ok ? "#15803d" : "#b91c1c"}">${esc(opts.status.text)}</div>`
    : "";
  const form =
    left > 0
      ? `<form method="post" action="/dashboard/inbox" style="margin-top:14px">
  <input type="hidden" name="lead" value="${esc(opts.leadId)}">
  <textarea name="text" maxlength="4000" required placeholder="Type your message to ${esc(opts.name)}…"></textarea>
  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px"><span style="font-size:13px">${windowBadge(left)}</span><button type="submit">Send</button></div>
</form>`
      : `<div class="note" style="background:#fff;border:1px solid ${LINE};margin-top:14px">The free reply window is closed (the customer last wrote more than 24 hours ago). WhatsApp allows a new message only after they message us again, or with an approved template.</div>`;
  return page(
    `${opts.name} – WhatsApp inbox`,
    `<p style="margin:0 0 10px"><a href="/dashboard/inbox">← All chats</a></p>
<h1 style="margin-bottom:2px">${esc(opts.name)}</h1>
<p class="muted" style="margin:0 0 14px"><a href="tel:+91${esc(local)}">${esc(local.slice(0, 5) + " " + local.slice(5))}</a> · <a href="https://crm.zoho.in/crm/tab/Leads/${esc(opts.leadId)}">Zoho</a></p>
${status}<div class="card" style="padding:12px;display:flex;flex-direction:column">${lines || '<div class="muted">No messages yet.</div>'}</div>${form}`
  );
}
