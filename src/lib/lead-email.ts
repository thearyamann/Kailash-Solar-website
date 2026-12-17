import { readEnv } from "@/lib/env";
import type { Intent } from "@/lib/whatsapp-bot";

/**
 * Lead email sent by our own server (Vercel), so it no longer depends on the old Lovable
 * Supabase function. Uses Resend's HTTP API. Only runs when RESEND_API_KEY is set in Vercel;
 * without it, nothing is sent here and the old backup email keeps working as before.
 *
 * Optional env: LEAD_EMAIL_TO — one or more addresses, comma-separated (default sales@kailashsolar.com),
 * LEAD_EMAIL_FROM (default "Kailash Solar Leads <leads@app.kailashsolar.com>" — the domain
 * app.kailashsolar.com is verified in the Kailash Solar Resend account).
 */
export function leadEmailEnabled(): boolean {
  return Boolean(readEnv("RESEND_API_KEY"));
}

const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/**
 * Owner's rules (15 Dec 2026):
 * - Email the team only when the customer asked for a person (call, visit, question, referral). Chats the bot
 *   answers by itself (hi, price, EMI, menu …) never send an email.
 * - One email per person: a second request within EMAIL_WINDOW_H is saved in Zoho, not emailed.
 * - The email says only what the customer wants – never what the team has to do.
 * Campaign, keyword, form name etc. are saved in Zoho, never in this email.
 */
export interface LeadEmail {
  shortSource: string; // "Meta Ads", "Google Ads", "WhatsApp", …
  firstSource?: string; // WhatsApp message from a lead we already had: its source in Zoho
  what: string; // what the customer wants, after the name: "wants a free site visit"
  name: string;
  phone: string; // 91XXXXXXXXXX
  pincode?: string;
  address?: string;
  monthlyBill?: string;
  plantSize?: string;
  preferredDate?: string;
  message?: string; // what they typed themselves
  note?: string; // one extra line (e.g. who referred them)
  mapUrl?: string;
  submittedAt: string;
  leadId?: string;
}

// Owner (15 Dec 2026): email ONLY when they want contact, a site visit, or refer someone (referral email: referral-flow.ts).
export const EMAIL_INTENTS: Intent[] = ["call", "visit_yes", "area", "location", "visit_again", "call_again", "go_visit", "go_call"];

/** What the customer wants, in their words' meaning (no instructions for the team). */
export function whatsappTask(intent: Intent): { what: string } {
  switch (intent) {
    case "visit":
    case "visit_yes":
    case "area":
    case "location":
      return { what: "wants a free site visit" };
    case "visit_again":
      return { what: "asked for a site visit before and has confirmed again" };
    case "go_visit":
      return { what: "was not interested before and now wants a free site visit" };
    case "go_call":
      return { what: "had the site visit and now wants a call about going ahead" };
    case "call":
      return { what: "wants a call back" };
    case "call_again":
      return { what: "asked for a call before and has confirmed again" };
    case "interested":
      return { what: "is interested in solar and wants a call" };
    case "media":
      return { what: "sent a photo or file and wants a call" };
    case "support":
      return { what: "has a problem with their solar system" };
    case "unknown":
      return { what: "has a question" };
    default:
      return { what: "wants to talk to the team" };
  }
}

/** Website form → what the customer wants. */
export const websiteTask = (isBooking: boolean): { what: string } => ({
  what: isBooking ? "wants a free site visit" : "wants a call about solar",
});

export const referralTask = (friend: string, referrer: string) => ({ what: `was referred by ${referrer}` });

/** One email per person: Zoho note written after each team email. */
// 7 days (owner, 15 Dec 2026): a repeated request in this time is answered "already registered", never emailed again.
export const EMAIL_WINDOW_H = 7 * 24;
/** Someone who already asked may confirm again after this time; that second confirming tap is emailed. */
export const CONFIRM_AGAIN_H = 24;
export const emailNoteTitle = (why: string) => `Team email @${new Date().toISOString()} | ${why}`;

/** True when this lead's notes show a team email in the last EMAIL_WINDOW_H hours. */
export function emailedWithin(titles: string[] | null | undefined, now = Date.now(), hours = EMAIL_WINDOW_H): boolean {
  return (titles || []).some((t) => {
    const at = Date.parse(t.match(/^Team email @(\S+)/)?.[1] || "");
    return Number.isFinite(at) && now - at < hours * 3600_000;
  });
}

// Same server instance: stops two quick messages (sent seconds apart) from both emailing before Zoho has the note.
const lastEmailByPhone = new Map<string, number>();
/** Claims the one email for this phone; false if it was already emailed within the window. */
export function claimEmail(phone: string, now = Date.now(), hours = EMAIL_WINDOW_H): boolean {
  const key = phone.replace(/\D/g, "").slice(-10);
  const last = lastEmailByPhone.get(key);
  if (last && now - last < hours * 3600_000) return false;
  if (lastEmailByPhone.size > 5000) lastEmailByPhone.clear();
  lastEmailByPhone.set(key, now);
  return true;
}

/** Where the lead came from, in words the team knows. Always shown (owner's rule). */
const SOURCE_NAMES: Record<string, string> = {
  "Meta Ads": "Facebook / Instagram ad",
  "Google Ads": "Google ad",
  "Google Search": "Google search (free)",
  "Facebook/Instagram": "Facebook / Instagram (free)",
  Direct: "Website (opened directly)",
  Other: "Another website",
  "Unknown source": "Website (source not known)",
};

/** Subject, HTML and plain text of the team email. Flat design: no shadows (owner's rule). */
export function buildLeadEmail(lead: LeadEmail): { subject: string; html: string; text: string } {
  const name = /^customer$/i.test(lead.name.trim()) || !lead.name.trim() ? "New customer" : lead.name.trim();
  const source = SOURCE_NAMES[lead.shortSource] || lead.shortSource;
  const time = lead.submittedAt.replace(/(\d{1,2}:\d{2}):\d{2}/, "$1"); // no seconds
  const local = lead.phone.slice(-10);
  const phone = `${local.slice(0, 5)} ${local.slice(5)}`;
  const area = (lead.address || "").replace(/^\d{6}\s*\(|\)$/g, "").trim();
  const place = [area, lead.pincode && !area.includes(lead.pincode) ? lead.pincode : ""].filter(Boolean).join(", ");
  const cameFrom = lead.firstSource ? `${source} (first came from: ${lead.firstSource})` : source;
  const subject = `${name} ${lead.what}${place ? ` – ${place}` : ""} | ${source}`.replace(/\s+/g, " ").slice(0, 200);

  const rows = (
    [
      ["Area", place],
      ["Monthly bill", lead.monthlyBill],
      ["Plant size", lead.plantSize && `${lead.plantSize} kW`],
      ["Visit date", lead.preferredDate],
      ["Referral", lead.note],
    ] as Array<[string, string | undefined]>
  ).filter(([, v]) => v);

  // Website theme (book-visit page): navy buttons, orange highlight, light grey page, white rounded card, thin borders.
  const NAVY = "#133B76";
  const ORANGE = "#E8850F";
  const INK = "#191E29";
  const MUTED = "#677080";
  const LINE = "#E3E7EC";
  const SOFT = "#F3F5F7";
  const FONT = "Montserrat,Inter,'Segoe UI',Arial,Helvetica,sans-serif";
  const BODY = "Inter,'Segoe UI',Arial,Helvetica,sans-serif";
  const button = (href: string, label: string, solid: boolean) =>
    `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:13px 22px;border-radius:12px;font-family:${BODY};font-size:15px;font-weight:600;text-decoration:none;${
      solid ? `background:${NAVY};color:#ffffff;border:1px solid ${NAVY}` : `background:#ffffff;color:${NAVY};border:1px solid ${LINE}`
    }">${label}</a>`;
  const link = (href: string, label: string) => `<a href="${esc(href)}" style="color:${NAVY};text-decoration:none;font-weight:600">${label}</a>`;
  const want = lead.what.charAt(0).toUpperCase() + lead.what.slice(1);

  const html = `
  <div style="background:${SOFT};padding:24px 12px;font-family:${BODY};color:${INK}">
    <div style="max-width:460px;margin:0 auto;background:#ffffff;border:1px solid ${LINE};border-radius:20px">
      <div style="padding:24px 24px 8px">
        <p style="margin:0 0 14px;font-size:12px;font-weight:600;letter-spacing:.6px;text-transform:uppercase;color:${MUTED}">${esc(cameFrom)}</p>
        <p style="margin:0;font-family:${FONT};font-size:24px;line-height:1.25;font-weight:700;color:${INK}">${esc(name)}</p>
        <p style="margin:4px 0 18px;font-family:${FONT};font-size:18px;line-height:1.35;font-weight:700;color:${ORANGE}">${esc(want)}</p>
        ${
          lead.message
            ? `<p style="margin:0 0 18px;padding:14px 16px;background:${SOFT};border-radius:12px;font-size:15px;line-height:1.5;color:${INK}">&ldquo;${esc(lead.message)}&rdquo;</p>`
            : ""
        }
        <div style="margin:0 0 10px">${button(`tel:+91${local}`, `Call ${phone}`, true)}${button(`https://wa.me/91${local}`, "WhatsApp", false)}</div>
      </div>
      ${
        rows.length
          ? `<table style="border-collapse:collapse;width:100%;font-size:14px">${rows
              .map(
                ([k, v]) =>
                  `<tr><td style="padding:12px 12px 12px 24px;border-top:1px solid ${LINE};color:${MUTED};white-space:nowrap;vertical-align:top;width:1%">${esc(k)}</td><td style="padding:12px 24px 12px 12px;border-top:1px solid ${LINE};color:${INK};font-weight:500">${esc(v)}</td></tr>`
              )
              .join("")}</table>`
          : ""
      }
      <p style="margin:0;padding:14px 24px;border-top:1px solid ${LINE};font-size:13px;color:${MUTED}">${esc(time)}${lead.mapUrl ? ` &nbsp;·&nbsp; ${link(lead.mapUrl, "See location")}` : ""}</p>
    </div>
  </div>`;

  const text = [
    `${name} ${lead.what}.`,
    ...(lead.message ? [`"${lead.message}"`] : []),
    "",
    `Phone: ${phone}`,
    `Came from: ${cameFrom}`,
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(lead.mapUrl ? [`Location: ${lead.mapUrl}`] : []),
    "",
    time,
  ].join("\n");
  return { subject, html, text };
}

/** Sends the lead email. Never throws; returns true when Resend accepted it. */
export async function sendLeadEmail(lead: LeadEmail): Promise<boolean> {
  const key = readEnv("RESEND_API_KEY");
  if (!key) return false;

  const to = readEnv("LEAD_EMAIL_TO", "sales@kailashsolar.com")
    .split(/[,;\s]+/)
    .map((a) => a.trim())
    .filter((a) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a))
    .slice(0, 10);
  if (!to.length) to.push("sales@kailashsolar.com");
  const from = readEnv("LEAD_EMAIL_FROM", "Kailash Solar Leads <leads@app.kailashsolar.com>");
  const { subject, html, text } = buildLeadEmail(lead);

  try {
    const send = () =>
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to, subject, html, text }),
      });
    let res = await send();
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1500));
      res = await send();
    }
    if (!res.ok) {
      console.error(`Lead email failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error("Lead email error:", err);
    return false;
  }
}
