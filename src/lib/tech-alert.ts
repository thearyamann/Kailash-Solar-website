import { istNowString, readEnv } from "@/lib/env";

/**
 * Technical problems only (owner, 17 Dec 2026): when our own retries did not solve it, the owner gets one email.
 * Never customer requests: those go to the lead inboxes (lead-email.ts). One email per problem every 6 hours.
 */
const TECH_EMAIL = "thearyamann15151@gmail.com";
const EVERY_MS = 6 * 3600_000;
const last = new Map<string, number>();

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Tokens or keys must never end up in an email. */
const clean = (v: string) =>
  v.replace(/(access_token|refresh_token|client_secret|client_id|Bearer|Zoho-oauthtoken|api[_-]?key)(["'=:\s]+)[^\s"'&,}]+/gi, "$1$2***").replace(/\b(EAA|re_|1000\.)[A-Za-z0-9._-]{12,}/g, "***");

export async function techAlert(key: string, problem: string, whatToDo: string, detail = ""): Promise<boolean> {
  const now = Date.now();
  if (now - (last.get(key) || 0) < EVERY_MS) return false;
  last.set(key, now);
  if (last.size > 500) last.clear();
  console.error(`[TECH ALERT] ${key}: ${problem} | ${clean(detail)}`);
  const apiKey = readEnv("RESEND_API_KEY");
  if (!apiKey) return false;
  const rows = [problem, `What to do: ${whatToDo}`, detail && `Technical detail: ${clean(detail).slice(0, 500)}`, `Time: ${istNowString()}`].filter(Boolean) as string[];
  const send = () =>
    fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        // The same problem seen by several servers at once is still one email.
        "Idempotency-Key": `tech-${key}-${Math.floor(now / EVERY_MS)}`.slice(0, 250),
      },
      body: JSON.stringify({
        from: readEnv("TECH_EMAIL_FROM", "Kailash Solar System <leads@app.kailashsolar.com>"),
        to: [TECH_EMAIL],
        subject: `⚠️ Technical problem: ${problem}`.slice(0, 150),
        text: rows.join("\n\n"),
        html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#16233B">${rows.map((r) => `<p style="margin:0 0 14px">${esc(r)}</p>`).join("")}</div>`,
      }),
    });
  try {
    let res = await send();
    if (!res.ok && (res.status >= 500 || res.status === 429)) {
      await new Promise((r) => setTimeout(r, 1500));
      res = await send();
    }
    if (!res.ok) last.delete(key);
    return res.ok;
  } catch (err) {
    last.delete(key);
    console.error("[TECH ALERT] email failed:", err);
    return false;
  }
}

/** Normal WhatsApp refusals about one customer or the 24-hour rule: nothing is broken, so no email. */
const NORMAL_REFUSALS = [131049, 131026, 131047, 131050, 130472, 131021, 131051, 131056];

/** What a WhatsApp error code means for the owner, or null when it is a normal refusal. */
export function whatsappProblem(code: number | undefined): { key: string; problem: string; todo: string } | null {
  if (code !== undefined && NORMAL_REFUSALS.includes(code)) return null;
  if (code === 131042) return { key: "wa-payment", problem: "WhatsApp messages are stopped: payment problem", todo: "Add funds to the WhatsApp wallet (Meta Billing → Accounts → Kailash Solar → Add funds)." };
  if (code === 190 || code === 0 || code === 102) return { key: "wa-token", problem: "WhatsApp login (token) has stopped working", todo: "A new WhatsApp token is needed in Vercel. No message goes out until then." };
  if (code === 131031 || code === 368 || code === 131048) return { key: "wa-account", problem: "WhatsApp has restricted our number or account", todo: "Open WhatsApp Manager → Overview and read the notice." };
  if (code !== undefined && code >= 132000 && code <= 132999) return { key: `wa-template-${code}`, problem: "A WhatsApp template message does not work", todo: "Check the templates in WhatsApp Manager (paused, rejected or changed)." };
  if (code === 133010 || code === 131005 || code === 10 || code === 200) return { key: "wa-permission", problem: "WhatsApp does not allow our system to send", todo: "Check the number and the permissions in WhatsApp Manager." };
  return { key: `wa-${code ?? "down"}`, problem: "WhatsApp did not accept a message, also after a retry", todo: "Usually a short problem at Meta. If this email comes again, it needs a check." };
}
