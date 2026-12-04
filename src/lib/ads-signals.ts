import crypto from "crypto";
import { readEnv, istDate } from "@/lib/env";
import { LEAD_STATUS } from "@/lib/lead-status";
import { META_PIXEL_ID } from "@/lib/meta-pixel";

/**
 * "Good lead" signals from Zoho to Meta and Google Ads.
 *
 * The team only moves leads through statuses in Zoho. Once a day the ads-signals cron:
 *  1. finds leads that reached Qualified / Site Visit Done / Won,
 *  2. writes the date each stage was first seen into the lead's "Ads Signal Sent" field
 *     (Zoho's renamed Skype_ID field), e.g. "Q20261205 V20261208 W20261220",
 *  3. sends each new stage to Meta (Conversions API) once.
 * Google Ads downloads /api/ads/google-conversions daily, built from the same stage dates
 * plus the GCLID saved on the lead, so Google learns which clicks became real customers.
 */

export type Stage = "Q" | "V" | "W";

export const STAGES: Record<Stage, { meta: string; google: string; label: string }> = {
  Q: { meta: "QualifiedLead", google: "CRM - Qualified lead", label: "Qualified" },
  V: { meta: "SiteVisitDone", google: "CRM - Site visit done", label: "Site visit done" },
  W: { meta: "Purchase", google: "CRM - Customer won", label: "Won" },
};

const S = LEAD_STATUS;
/**
 * Stages a status implies. "Won" is its own signal (Meta "Purchase", the main goal) and does
 * not also claim a site visit — only leads the team actually marks Site Visit Done send that.
 */
export function stagesFor(status: string | null | undefined): Stage[] {
  switch ((status || "").trim()) {
    case S.WON:
      return ["Q", "W"];
    case S.VISIT_DONE:
    case S.QUOTATION_SENT:
      return ["Q", "V"];
    case S.QUALIFIED:
    case S.VISIT_SCHEDULED:
      return ["Q"];
    default:
      return [];
  }
}

/** "Q20261205 V20261208" → { Q: "2026-12-05", V: "2026-12-08" } */
export function parseSignals(field: string | null | undefined): Partial<Record<Stage, string>> {
  const out: Partial<Record<Stage, string>> = {};
  const re = /\b([QVW])(\d{4})(\d{2})(\d{2})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(field || ""))) out[m[1] as Stage] = `${m[2]}-${m[3]}-${m[4]}`;
  return out;
}

export function formatSignals(s: Partial<Record<Stage, string>>): string {
  return (["Q", "V", "W"] as Stage[])
    .filter((k) => s[k])
    .map((k) => `${k}${s[k]!.replace(/-/g, "")}`)
    .join(" ");
}

export function clickIdsFrom(description: string | null | undefined): { gclid?: string; fbclid?: string } {
  const d = description || "";
  const g = d.match(/^GCLID:\s*(\S+)/m)?.[1];
  const f = d.match(/^FBCLID:\s*(\S+)/m)?.[1];
  return { gclid: g, fbclid: f };
}

const sha = (v: string) => crypto.createHash("sha256").update(v.trim().toLowerCase()).digest("hex");

function phoneE164(lead: any): string {
  const digits = String(lead.Phone || lead.Mobile || "").replace(/\D/g, "");
  const last10 = digits.slice(-10);
  return /^[6-9]\d{9}$/.test(last10) ? `91${last10}` : "";
}

/** Sends one stage of one lead to Meta's Conversions API. Returns true when Meta accepted it. */
export async function sendMetaSignal(lead: any, stage: Stage): Promise<{ ok: boolean; error?: string }> {
  const token = readEnv("META_CAPI_TOKEN");
  if (!token) return { ok: false, error: "META_CAPI_TOKEN not set" };
  const ph = phoneE164(lead);
  const zp = String(lead.Zip_Code || "").replace(/\D/g, "");
  const { fbclid } = clickIdsFrom(lead.Description);
  const created = Date.parse(lead.Created_Time) || Date.now();
  const user_data: Record<string, unknown> = {
    country: [sha("in")],
    external_id: [sha(String(lead.id))],
  };
  if (ph) user_data.ph = [sha(ph)];
  if (zp.length === 6) user_data.zp = [sha(zp)];
  if (fbclid) user_data.fbc = `fb.1.${created}.${fbclid}`;

  const value = Number(lead.Annual_Revenue) || 0; // Zoho "Quote / Order Value"
  const event = {
    event_name: STAGES[stage].meta,
    event_time: Math.floor(Date.now() / 1000),
    event_id: `crm_${stage}_${lead.id}`,
    action_source: "system_generated",
    user_data,
    custom_data: {
      event_source: "crm",
      lead_event_source: "Zoho CRM",
      currency: "INR",
      ...(stage === "W" ? { value: value > 0 ? value : 1 } : {}),
    },
  };
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${META_PIXEL_ID}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: [event] }),
    });
    if (!res.ok) return { ok: false, error: `${res.status} ${(await res.text()).slice(0, 200)}` };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || "network error" };
  }
}

/** Google Ads offline-conversion CSV ("Schedule from HTTPS" upload). */
export function googleConversionsCsv(leads: any[], sinceDays = 90): string {
  const since = istDate(new Date(Date.now() - sinceDays * 86_400_000));
  const lines = [
    "Parameters:TimeZone=Asia/Calcutta",
    "Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency",
  ];
  const csv = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  for (const lead of leads) {
    const { gclid } = clickIdsFrom(lead.Description);
    if (!gclid) continue;
    const sig = parseSignals(lead.Skype_ID);
    for (const stage of ["Q", "V", "W"] as Stage[]) {
      const day = sig[stage];
      if (!day || day < since) continue;
      const value = stage === "W" ? String(Number(lead.Annual_Revenue) || 1) : "";
      lines.push([csv(gclid), csv(STAGES[stage].google), `${day} 12:00:00`, value, value ? "INR" : ""].join(","));
    }
  }
  return lines.join("\n") + "\n";
}
