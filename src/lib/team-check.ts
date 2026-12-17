import { readEnv } from "@/lib/env";
import { LEAD_STATUS } from "@/lib/lead-status";

/**
 * Owner's rule (17 Dec 2026): when the team took no action on a lead for two days (no Visit booked, Call later or
 * Not interested), one email says so, to sales@kailashsolar.com ONLY. Each lead is mentioned once: on Wednesday
 * morning the email is about Monday's leads.
 */
const TO = "sales@kailashsolar.com";
const NO_ACTION: string[] = [LEAD_STATUS.NEW, LEAD_STATUS.NOT_REACHABLE];
const PAGE = "https://www.kailashsolar.com/zohoupdate";

const istDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Leads of the day before yesterday (India time) that nobody has updated. The same phone counts once. */
export function notUpdated(leads: any[], now = new Date()): { day: Date; leads: any[] } {
  const day = new Date(now.getTime() - 2 * 86_400_000);
  const phone = (l: any) => String(l.Phone || l.Mobile || "").replace(/\D/g, "").slice(-10);
  // Saved twice (website + WhatsApp) and one of them updated: that is an action.
  const done = new Set(leads.filter((l) => !NO_ACTION.includes(l.Lead_Status || LEAD_STATUS.NEW)).map(phone).filter(Boolean));
  const seen = new Set<string>();
  const open = leads.filter((l) => {
    if (!l.Created_Time || istDay(new Date(l.Created_Time)) !== istDay(day)) return false;
    if (!NO_ACTION.includes(l.Lead_Status || LEAD_STATUS.NEW)) return false;
    const p = phone(l) || String(l.id);
    if (done.has(p) || seen.has(p)) return false;
    seen.add(p);
    return true;
  });
  return { day, leads: open };
}

export function buildTeamCheckEmail(day: Date, leads: any[]): { subject: string; html: string; text: string } {
  const weekday = day.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long" });
  const date = day.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
  const n = leads.length;
  const subject = `Your team has not updated ${n} lead${n === 1 ? "" : "s"} from ${weekday} (${date})`;
  const rows = leads.map((l) => {
    const p = String(l.Phone || l.Mobile || "").replace(/\D/g, "").slice(-10);
    return { name: String(l.Full_Name || "Customer"), p, info: [l.Lead_Source, l.Rating && `Bill ${l.Rating}`].filter(Boolean).join(" · ") };
  });
  const intro = `No action for 2 days: no Visit booked, Call later or Not interested.`;
  const text = [subject, "", intro, "", ...rows.map((r) => `${r.name} – ${r.p}${r.info ? ` – ${r.info}` : ""}`), "", `Update them here: ${PAGE}`].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#16233B;font-size:16px;line-height:1.5">
<h2 style="margin:0 0 6px;color:#133B76;font-size:21px">${esc(subject)}</h2><p style="margin:0 0 16px">${intro}</p>
${rows
  .map(
    (r) => `<div style="border:1px solid #DCE5F2;border-radius:12px;padding:12px 14px;margin:0 0 8px"><b>${esc(r.name)}</b><br><a href="tel:+91${esc(r.p)}" style="color:#133B76">${esc(r.p.slice(0, 5) + " " + r.p.slice(5))}</a>${r.info ? `<br><span style="color:#5B6B85;font-size:14px">${esc(r.info)}</span>` : ""}</div>`
  )
  .join("\n")}
<p style="margin:18px 0 0"><a href="${PAGE}" style="background:#133B76;color:#fff;padding:13px 22px;border-radius:12px;text-decoration:none;font-weight:bold;display:inline-block">Open the update page</a></p></div>`;
  return { subject, html, text };
}

export async function sendTeamCheckEmail(day: Date, leads: any[]): Promise<{ ok: boolean; error?: string }> {
  const key = readEnv("RESEND_API_KEY");
  if (!key) return { ok: false, error: "RESEND_API_KEY not set" };
  const send = () =>
    fetch("https://api.resend.com/emails", {
      method: "POST",
      // The same day's email can't go twice, even if the timer runs twice.
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `team-check-${istDay(day)}` },
      body: JSON.stringify({ from: readEnv("LEAD_EMAIL_FROM", "Kailash Solar Leads <leads@app.kailashsolar.com>"), to: [TO], ...buildTeamCheckEmail(day, leads) }),
    });
  let error = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await send();
      if (res.ok) return { ok: true };
      error = `${res.status} ${(await res.text()).slice(0, 200)}`;
      if (res.status < 500 && res.status !== 429) break;
    } catch (err: any) {
      error = err?.message || "network error";
    }
    if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1500));
  }
  return { ok: false, error };
}
