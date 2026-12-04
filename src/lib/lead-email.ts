import { readEnv } from "@/lib/env";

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

export interface LeadEmail {
  shortSource: string; // "Meta Ads", "Google Ads", "Google Search", "Direct", ...
  sourceLines: string[]; // "Lead Source (ad/channel): …", "Campaign: …", "Keyword: …", …
  form: string;
  name: string;
  phone: string; // 91XXXXXXXXXX
  pincode?: string;
  address?: string;
  monthlyBill?: string;
  plantSize?: string;
  preferredDate?: string;
  message?: string;
  submittedAt: string;
  leadId?: string;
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
  const area = (lead.address || "").replace(/^\d{6}\s*\(|\)$/g, "").trim() || lead.pincode || "";
  const subject = [`[${lead.shortSource}] New lead: ${lead.name}`, area, lead.monthlyBill && `bill ${lead.monthlyBill}`]
    .filter(Boolean)
    .join(" – ")
    .slice(0, 200);

  const rows: Array<[string, string | undefined]> = [
    ["Name", lead.name],
    ["Phone", `+${lead.phone}`],
    ["PIN code", lead.pincode],
    ["Area / address", lead.address],
    ["Monthly bill", lead.monthlyBill],
    ["Plant size", lead.plantSize && `${lead.plantSize} kW`],
    ["Preferred visit date", lead.preferredDate],
    ["Message", lead.message],
    ["Form", lead.form],
    ["Submitted", lead.submittedAt],
  ];
  const td = "padding:10px;border:1px solid #ddd;";
  const zohoLink = lead.leadId && /^\d+$/.test(lead.leadId)
    ? `<p><a href="https://crm.zoho.in/crm/tab/Leads/${lead.leadId}">Open this lead in Zoho</a></p>`
    : "";

  const html = `
    <h2 style="margin:0 0 12px">New solar lead</h2>
    <p style="font-size:16px;padding:12px 16px;background:#FFF4E5;border-left:4px solid #F59E0B;max-width:568px">
      <strong>Lead came from: ${esc(lead.shortSource)}</strong><br>
      ${lead.sourceLines.map((l) => esc(l)).join("<br>")}
    </p>
    <table style="border-collapse:collapse;width:100%;max-width:600px">
      ${rows
        .filter(([, v]) => v)
        .map(([k, v]) => `<tr><td style="${td}font-weight:bold">${esc(k)}</td><td style="${td}">${esc(v)}</td></tr>`)
        .join("")}
    </table>
    <p><a href="https://wa.me/${esc(lead.phone)}">WhatsApp the customer</a></p>
    ${zohoLink}`;

  const text = [
    `Lead came from: ${lead.shortSource}`,
    ...lead.sourceLines,
    "",
    ...rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
  ].join("\n");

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
