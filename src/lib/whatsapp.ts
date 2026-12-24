/**
 * Meta WhatsApp Cloud API (v21.0) helpers for Kailash Solar.
 * Every outgoing message goes through `sendWhatsapp`, which enforces the optional
 * WHATSAPP_ALLOWED_RECIPIENTS safety allowlist (used for testing so nobody else gets messaged).
 */
import { readEnv, istNowString, toWhatsappNumber } from "@/lib/env";
import { techAlert, whatsappProblem } from "@/lib/tech-alert";
import { recordSent } from "@/lib/outbox";
import { OUR_CALLBACK } from "@/lib/campaign-status";

export type SendResult = { ok: boolean; messageId?: string; error?: string };

const DEFAULT_TEAM_NUMBER = "918999999654";

/** Official Kailash Solar team WhatsApp number that receives lead alerts. */
export function teamWhatsappNumber(): string {
  return toWhatsappNumber(readEnv("TEAM_WHATSAPP_NUMBER") || readEnv("WHATSAPP_NUMBER") || DEFAULT_TEAM_NUMBER) || DEFAULT_TEAM_NUMBER;
}

export function hasWhatsappCredentials(): boolean {
  return Boolean(readEnv("META_WHATSAPP_TOKEN") && readEnv("META_PHONE_NUMBER_ID"));
}

function allowedRecipients(): string[] | null {
  const list = readEnv("WHATSAPP_ALLOWED_RECIPIENTS");
  if (!list) return null;
  return list.split(",").map((n) => toWhatsappNumber(n)).filter(Boolean);
}

async function sendWhatsapp(to: string, payload: Record<string, any>): Promise<SendResult> {
  const token = readEnv("META_WHATSAPP_TOKEN");
  const phoneId = readEnv("META_PHONE_NUMBER_ID");
  if (!token || !phoneId) return { ok: false, error: "Meta WhatsApp credentials not set" };

  const recipient = toWhatsappNumber(to);
  if (!recipient) return { ok: false, error: `Invalid phone number: ${to}` };

  const allowlist = allowedRecipients();
  if (allowlist && !allowlist.includes(recipient)) {
    console.warn(`[WhatsApp] Blocked send to +${recipient} (not in WHATSAPP_ALLOWED_RECIPIENTS)`);
    return { ok: false, error: "Blocked by WHATSAPP_ALLOWED_RECIPIENTS" };
  }

  let error = "";
  let code: number | undefined;
  for (let attempt = 1; attempt <= 3; attempt++) {
    let again = false;
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        // Every message we send carries callback data, so the webhook can tell Meta campaign messages (without it) apart.
        body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: recipient, biz_opaque_callback_data: OUR_CALLBACK, ...payload }),
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      const messageId = data?.messages?.[0]?.id;
      if (res.ok && messageId) {
        // A copy for the team inbox (only kept while a customer's chat is being handled, see src/lib/outbox.ts).
        recordSent(recipient, payload);
        return { ok: true, messageId };
      }
      code = typeof data?.error?.code === "number" ? data.error.code : undefined;
      error = data?.error?.message || `Meta API error (${res.status})`;
      // Meta refused it for a short reason (busy, too fast), so it was certainly not sent: safe to try again.
      again = res.status === 429 || (code !== undefined ? RETRY_CODES.includes(code) : res.status >= 500);
    } catch (err: any) {
      // No answer at all: it may have been sent, so a retry could send it twice.
      code = undefined;
      error = err?.message || "Network error";
    }
    if (!again || attempt === 3) break;
    await new Promise((r) => setTimeout(r, attempt * 1200));
  }
  // Still not solved: a technical problem is emailed to the owner (normal refusals and team alerts are not).
  const problem = recipient === teamWhatsappNumber() ? null : whatsappProblem(code);
  if (problem) await techAlert(problem.key, problem.problem, problem.todo, `${code ?? ""} ${error}`).catch(() => false);
  return { ok: false, error };
}

/** Meta's "try again" errors: temporary problem, service not available, too many messages at once. */
const RETRY_CODES = [1, 2, 4, 80007, 130429, 131000, 131016, 131057];

/**
 * Blue ticks + the "typing…" bubble on the customer's phone while we prepare the answer.
 * WhatsApp removes the bubble when our reply arrives (or after 25 seconds). Never throws: it is only cosmetic.
 */
export async function showTyping(incomingMessageId: string | undefined): Promise<void> {
  const token = readEnv("META_WHATSAPP_TOKEN");
  const phoneId = readEnv("META_PHONE_NUMBER_ID");
  if (!token || !phoneId || !incomingMessageId) return;
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        status: "read",
        message_id: incomingMessageId,
        typing_indicator: { type: "text" },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) console.warn(`[Typing] not shown (${res.status})`);
  } catch (err: any) {
    console.warn("[Typing] not shown:", err?.message);
  }
}

/**
 * Free-form text message. Meta only delivers these inside the 24-hour customer-service window
 * (the recipient must have messaged our WhatsApp number in the last 24 hours).
 */
export function sendWhatsappText(to: string, body: string): Promise<SendResult> {
  return sendWhatsapp(to, { type: "text", text: { body, preview_url: false } });
}

/** Free-form message with up to 3 tap buttons (inside the 24-hour window). Button ids come back in the webhook. */
export function sendWhatsappButtons(
  to: string,
  body: string,
  buttons: { id: string; title: string }[],
  imageUrl?: string,
  /** Comes back in Meta's delivery status, so a message that was not delivered can be recognised there. */
  callbackData?: string
): Promise<SendResult> {
  return sendWhatsapp(to, {
    ...(callbackData ? { biz_opaque_callback_data: callbackData.slice(0, 512) } : {}),
    type: "interactive",
    interactive: {
      type: "button",
      ...(imageUrl ? { header: { type: "image", image: { link: imageUrl } } } : {}),
      body: { text: body },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) },
    },
  });
}

/**
 * Free-form message with one button that opens a link (inside the 24-hour window). WhatsApp does not allow link
 * buttons and tap buttons in the same message. If Meta refuses it, the link goes out as plain text.
 */
export async function sendWhatsappLink(to: string, body: string, buttonLabel: string, url: string, footer?: string): Promise<SendResult> {
  const sent = await sendWhatsapp(to, {
    type: "interactive",
    interactive: {
      type: "cta_url",
      body: { text: body.slice(0, 1024) },
      ...(footer ? { footer: { text: footer.slice(0, 60) } } : {}),
      action: { name: "cta_url", parameters: { display_text: buttonLabel.slice(0, 20), url } },
    },
  });
  if (sent.ok) return sent;
  console.warn(`[WhatsApp] link button to +${to} refused (${sent.error}); sending the link as text`);
  return sendWhatsappText(to, `${body}\n\n${url}`);
}

/** Free-form list message ("menu"): one button that opens up to 10 rows (inside the 24-hour window). */
export function sendWhatsappList(
  to: string,
  body: string,
  buttonLabel: string,
  rows: { id: string; title: string; description?: string }[],
  sectionTitle = "Menu"
): Promise<SendResult> {
  return sendWhatsapp(to, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: body.slice(0, 1024) },
      action: {
        button: buttonLabel.slice(0, 20),
        sections: [
          {
            title: sectionTitle.slice(0, 24),
            rows: rows.slice(0, 10).map((r) => ({
              id: r.id,
              title: r.title.slice(0, 24),
              ...(r.description ? { description: r.description.slice(0, 72) } : {}),
            })),
          },
        ],
      },
    },
  });
}

export function sendWhatsappTemplate(
  to: string,
  name: string,
  language: string,
  components: any[] = [],
  /** Comes back in Meta's delivery-status webhooks, so a failed send can be recognised there. */
  callbackData?: string
): Promise<SendResult> {
  return sendWhatsapp(to, {
    type: "template",
    template: { name, language: { code: language }, components },
    ...(callbackData ? { biz_opaque_callback_data: callbackData.slice(0, 512) } : {}),
  });
}

/** True if the template exists in our WhatsApp Business Account and Meta has approved it. */
export async function isTemplateApproved(name: string, category?: "UTILITY" | "MARKETING"): Promise<boolean> {
  const token = readEnv("META_WHATSAPP_TOKEN");
  const wabaId = readEnv("META_WABA_ID");
  if (!token || !wabaId) return false;
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${wabaId}/message_templates?name=${encodeURIComponent(name)}&fields=name,status,category`,
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
    );
    const data = await res.json().catch(() => ({}));
    return (data?.data || []).some((t: any) => t.name === name && t.status === "APPROVED" && (!category || t.category === category));
  } catch {
    return false;
  }
}

// Website lead confirmation (owner, 14 Dec 2026): the MAIN message has the van flyer and the ₹3,000 referral offer
// (Meta bills it as marketing, ~₹0.86). If Meta refuses it or can't deliver it, the UTILITY backup (~₹0.12) goes out.
const CONFIRM_MAIN = "kailash_enquiry_received_v2";
const CONFIRM_BACKUP = "kailash_enquiry_received";
const CONFIRM_LAST_RESORT = "kailash_interested_ack"; // no name or buttons
const CONFIRM_IMAGE = "https://www.kailashsolar.com/marketing/kailash_followup_flyer.png";
const CONFIRM_CALLBACK = "lead_confirm_main:";

/** Name for "Namaste {name} ji!": one line, no links or symbols, never empty (Meta rejects empty values). */
export function greetingName(name: string | null | undefined): string {
  const clean = (name || "")
    .replace(/https?:\S+|www\.\S+/gi, " ")
    .replace(/[^A-Za-z\u00C0-\u024F\u0900-\u097F.' -]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+ji$/i, "")
    .slice(0, 40)
    .trim();
  return !/[A-Za-z\u00C0-\u024F\u0904-\u0939]/.test(clean) || /^customer$/i.test(clean) ? "Sir/Madam" : clean;
}

const nameParam = (name: string) => ({ type: "body", parameters: [{ type: "text", text: greetingName(name) }] });

/** Utility confirmation, used when the main one is refused or not delivered. */
export async function sendLeadConfirmationBackup(to: string, name: string): Promise<SendResult> {
  const backup = await sendWhatsappTemplate(to, CONFIRM_BACKUP, "en", [nameParam(name)]);
  if (backup.ok) return backup;
  console.error(`✗ Backup confirmation to +${to} failed: ${backup.error}`);
  return sendWhatsappTemplate(to, CONFIRM_LAST_RESORT, "en");
}

/** WhatsApp confirmation to a customer who just submitted a website form (works outside the 24h window). */
export async function sendLeadConfirmation(to: string, name: string): Promise<SendResult> {
  const main = await sendWhatsappTemplate(
    to,
    CONFIRM_MAIN,
    "en",
    [{ type: "header", parameters: [{ type: "image", image: { link: CONFIRM_IMAGE } }] }, nameParam(name)],
    CONFIRM_CALLBACK + greetingName(name)
  );
  if (main.ok) return main;
  console.warn(`Main confirmation to +${to} refused (${main.error}); sending the backup`);
  return sendLeadConfirmationBackup(to, name);
}

/** If a failed delivery status belongs to the main confirmation, returns the customer's name; otherwise null. */
export function failedConfirmationName(status: any): string | null {
  const data = status?.biz_opaque_callback_data;
  return typeof data === "string" && data.startsWith(CONFIRM_CALLBACK) ? data.slice(CONFIRM_CALLBACK.length) : null;
}

export type LeadAlert = {
  name: string;
  phone: string;
  source: string;
  city?: string | null;
  pincode?: string | null;
  address?: string | null;
  message?: string | null;
  extra?: string | null;
  leadId?: string | null;
  isNewLead?: boolean;
};

export function buildTeamLeadAlert(lead: LeadAlert): string {
  const phone = toWhatsappNumber(lead.phone);
  const lines = [
    `🔥 *INTERESTED LEAD – Kailash Solar*`,
    ``,
    `This person is interested. Please contact them now.`,
    ``,
    `👤 *Name:* ${lead.name || "Customer"}`,
    `📞 *Phone:* ${phone ? `+${phone}` : lead.phone}`,
  ];
  if (lead.pincode) lines.push(`📮 *PIN Code:* ${lead.pincode}`);
  if (lead.city) lines.push(`📍 *City:* ${lead.city}`);
  if (lead.address) lines.push(`🏠 *Address:* ${lead.address}`);
  if (lead.extra) lines.push(lead.extra);
  if (lead.message) lines.push(`💬 *Message:* "${lead.message.slice(0, 300)}"`);
  lines.push(`🔗 *Source:* ${lead.source}${lead.isNewLead ? " (new lead)" : ""}`);
  if (lead.leadId) lines.push(`🆔 *Zoho Lead ID:* ${lead.leadId}`);
  lines.push(`🕒 ${istNowString()}`);
  if (phone) lines.push(``, `👉 Call: +${phone}`, `👉 WhatsApp: https://wa.me/${phone}`);
  return lines.join("\n");
}

/** Sends the interested-lead alert to the official team WhatsApp number as a free-form (non-marketing) message. */
export async function sendTeamLeadAlert(lead: LeadAlert): Promise<SendResult> {
  const team = teamWhatsappNumber();
  const result = await sendWhatsappText(team, buildTeamLeadAlert(lead));
  if (result.ok) {
    console.log(`✓ Team lead alert sent to +${team} for ${lead.name} (+${toWhatsappNumber(lead.phone)})`);
  } else {
    console.error(`✗ Team lead alert to +${team} failed: ${result.error}`);
  }
  return result;
}
