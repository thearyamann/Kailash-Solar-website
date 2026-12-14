import { readEnv } from "@/lib/env";
import { callTime, type Intent } from "@/lib/whatsapp-bot";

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
 * Owner's rule (14 Dec 2026): the team reads only what happened, what to do, and the customer's details.
 * Campaign, keyword, form name etc. are saved in Zoho, never in this email.
 */
export interface LeadEmail {
  shortSource: string; // "Meta Ads", "Google Ads", "WhatsApp", …
  firstSource?: string; // WhatsApp message from a lead we already had: its source in Zoho
  what: string; // after the name: "booked a free site visit"
  todo: string; // "Call now and fix the visit time."
  name: string;
  phone: string; // 91XXXXXXXXXX
  pincode?: string;
  address?: string;
  monthlyBill?: string;
  plantSize?: string;
  preferredDate?: string;
  message?: string;
  note?: string; // one extra line for the team
  mapUrl?: string;
  submittedAt: string;
  leadId?: string;
}

/** "now" in office hours; otherwise the time the customer was told ("tomorrow after 9 AM"). */
const callWhen = () => callTime("en").replace("shortly", "now");

/** WhatsApp request → what happened + what the team has to do. */
export function whatsappTask(intent: Intent): { what: string; todo: string } {
  const when = callWhen();
  switch (intent) {
    case "visit":
    case "area":
      return { what: "wants a free site visit", todo: `Call ${when} and fix the visit time.` };
    case "location":
      return { what: "shared their location for a site visit", todo: `Call ${when} and fix the visit time.` };
    case "interested":
      return { what: "is interested in solar", todo: `Call ${when} and offer a free site visit.` };
    case "call":
      return { what: "asked for a call", todo: `Call ${when}.` };
    case "voice":
      return { what: "sent a voice message", todo: `Call ${when} and ask what they need.` };
    case "media":
      return { what: "sent a photo or file", todo: `Call ${when} and ask what they need.` };
    case "unknown":
      return { what: "asked a question", todo: `Call ${when} and answer it.` };
    default:
      return { what: "messaged us on WhatsApp", todo: `Call ${when} and ask if they want solar.` };
  }
}

/** Website form → what happened + what the team has to do. */
export function websiteTask(isBooking: boolean): { what: string; todo: string } {
  const when = callWhen() === "now" ? "now" : "as soon as possible";
  return isBooking
    ? { what: "booked a free site visit", todo: `Call ${when} and fix the visit time.` }
    : { what: "sent an enquiry", todo: `Call ${when} and offer a free site visit.` };
}

export const referralTask = (friend: string, referrer: string) => ({
  what: `was referred by ${referrer}`,
  todo: `Call ${friend} ${callWhen()} and say ${referrer} referred them.`,
});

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

/** Subject, HTML and plain text of the team email. */
export function buildLeadEmail(lead: LeadEmail): { subject: string; html: string; text: string } {
  const name = /^customer$/i.test(lead.name.trim()) || !lead.name.trim() ? "New customer" : lead.name.trim();
  const source = SOURCE_NAMES[lead.shortSource] || lead.shortSource;
  const time = lead.submittedAt.replace(/(\d{1,2}:\d{2}):\d{2}/, "$1"); // no seconds
  const local = lead.phone.slice(-10);
  const phone = `${local.slice(0, 5)} ${local.slice(5)}`;
  const area = (lead.address || "").replace(/^\d{6}\s*\(|\)$/g, "").trim();
  const subject = `${name} ${lead.what}${area || lead.pincode ? ` – ${area || lead.pincode}` : ""} | ${source}`
    .replace(/\s+/g, " ")
    .slice(0, 200);

  const rows = (
    [
      ["Came from", lead.firstSource ? `${source} (first came from: ${lead.firstSource})` : source],
      ["Phone", phone],
      ["Area", [area, lead.pincode && !area.includes(lead.pincode) ? lead.pincode : ""].filter(Boolean).join(", ")],
      ["Monthly bill", lead.monthlyBill],
      ["Plant size", lead.plantSize && `${lead.plantSize} kW`],
      ["Visit date", lead.preferredDate],
      ["Message", lead.message],
      ["Note", lead.note],
    ] as Array<[string, string | undefined]>
  ).filter(([, v]) => v);

  const zohoUrl = lead.leadId && /^\d+$/.test(lead.leadId) ? `https://crm.zoho.in/crm/tab/Leads/${lead.leadId}` : "";
  const button = (href: string, label: string, bg: string) =>
    `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 20px;background:${bg};color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold">${label}</a>`;
  const link = (href: string, label: string) => `<a href="${esc(href)}" style="color:#1d4ed8">${label}</a>`;

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:520px;color:#111827;font-size:16px;line-height:1.5">
      <p style="margin:0 0 4px;font-size:20px"><strong>${esc(name)}</strong> ${esc(lead.what)}.</p>
      <p style="margin:0 0 16px"><strong>What to do:</strong> ${esc(lead.todo)}</p>
      <div style="margin:0 0 8px">${button(`tel:+91${local}`, `Call ${phone}`, "#1d4ed8")}${button(`https://wa.me/91${local}`, "WhatsApp", "#15803d")}</div>
      <table style="border-collapse:collapse;font-size:16px">
        ${rows
          .map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#6b7280;vertical-align:top">${esc(k)}</td><td style="padding:4px 0">${esc(v)}</td></tr>`)
          .join("")}
      </table>
      <p style="margin:16px 0 0;font-size:13px;color:#6b7280">${esc(time)}${
        lead.mapUrl ? ` · ${link(lead.mapUrl, "See location")}` : ""
      }${zohoUrl ? ` · ${link(zohoUrl, "Open in Zoho")}` : ""}</p>
    </div>`;

  const text = [
    `${name} ${lead.what}.`,
    `What to do: ${lead.todo}`,
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...(lead.mapUrl ? [`Location: ${lead.mapUrl}`] : []),
    "",
    time,
    ...(zohoUrl ? [`Zoho: ${zohoUrl}`] : []),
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
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject, html, text }),
    });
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
