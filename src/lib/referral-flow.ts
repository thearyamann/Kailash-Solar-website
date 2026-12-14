/**
 * ₹3,000 referral chat on WhatsApp (owner's flow, 12 Dec 2026):
 *   customer taps "Refer a Friend" → [English] / [हिंदी] buttons → friend's NAME → friend's PHONE →
 *   thank-you in the chosen language, friend saved as a Zoho lead ("Referral – WhatsApp"),
 *   email to both lead inboxes, and a team WhatsApp alert.
 *
 * The step is remembered as a note title on the referring customer's Zoho lead (no database on this site):
 *   "Referral – <ask lang|ask name|ask phone|done> @<ISO time> | <en|hi> | <friend> | <extra>"
 * The newest step (by its timestamp) wins; a step older than STEP_TTL_HOURS is ignored, so a
 * half-finished chat never hijacks later messages.
 * Bank/account details are NOT collected on WhatsApp; the team asks for them on the call.
 */
import { addNoteToZohoLead, createZohoLead, findZohoLeadByPhone, hasZohoCredentials } from "@/lib/zoho";
import { sendTeamLeadAlert, sendWhatsappButtons, sendWhatsappText } from "@/lib/whatsapp";
import { istNowString } from "@/lib/env";
import { sendLeadEmail } from "@/lib/lead-email";

const PREFIX = "Referral – ";
const STEP_TTL_HOURS = 48;
const PHONE_DISPLAY = "8-999-999-654";

export type Lang = "en" | "hi" | "hg"; // hg = Hinglish
export const LANG_NAME: Record<Lang, string> = { en: "English", hi: "Hindi", hg: "Hinglish" };
export const LANG_BUTTON_IDS = { en: "ref_lang_en", hi: "ref_lang_hi" } as const;

/** First message: one tap to pick the language (shown in both, so anyone can read it). */
export const LANG_PICKER = "Please choose your language 👇\nकृपया अपनी भाषा चुनें 👇";

// After the choice, every message is ONLY in the chosen language.
export const REFERRAL_MESSAGES: Record<
  Lang,
  { askName: string; askPhone: (f: string) => string; badPhone: string; thanks: (f: string) => string }
> = {
  en: {
    askName: "Thank you! 🙏\nPlease type the *name* of the person you want to refer.",
    askPhone: (f) => `Great! 👍\nNow please type *${f}*'s *mobile number*.`,
    badPhone: "Please type a correct *10-digit* mobile number. 🙏",
    thanks: (f) =>
      `Thank you for your referral! 🙏\n\n` +
      `We will contact *${f}* and let you know if they are ready to get solar.\n\n` +
      `If they get solar installed, you will get a *₹3,000 referral bonus* directly in your account. ` +
      `Our team will ask you for your account number and other details.\n\n` +
      `Any questions? Call us: 📞 ${PHONE_DISPLAY}\n\n` +
      `*Kailash Solar – Meerut's No. 1 Solar Company.*`,
  },
  hi: {
    askName: "धन्यवाद! 🙏\nआप जिसे refer करना चाहते हैं, कृपया उनका *नाम* लिखें।",
    askPhone: (f) => `बढ़िया! 👍\nअब *${f}* जी का *मोबाइल नंबर* लिखें।`,
    badPhone: "कृपया *10 अंकों* का सही मोबाइल नंबर लिखें। 🙏",
    thanks: (f) =>
      `आपके referral के लिए धन्यवाद! 🙏\n\n` +
      `हम *${f}* जी से संपर्क करेंगे और आपको बताएंगे कि वो solar लगवाने के लिए तैयार हैं या नहीं।\n\n` +
      `अगर वो solar लगवाते हैं, तो आपको *₹3,000 refer bonus* सीधे आपके account में मिलेगा। ` +
      `इसके लिए हमारी team आपसे आपका account number और बाकी details ले लेगी।\n\n` +
      `कोई भी सवाल हो तो हमें call करें: 📞 ${PHONE_DISPLAY}\n\n` +
      `*Kailash Solar – Meerut's No. 1 Solar Company.*`,
  },
  hg: {
    askName: "Dhanyavaad! 🙏\nAap jise refer karna chahte hain, unka *naam* likhein.",
    askPhone: (f) => `Badhiya! 👍\nAb *${f}* ji ka *mobile number* likhein.`,
    badPhone: "Kripya *10 digit* ka sahi mobile number likhein. 🙏",
    thanks: (f) =>
      `Aapke referral ke liye dhanyavaad! 🙏\n\n` +
      `Hum *${f}* ji se baat karenge aur aapko batayenge ki woh solar lagwane ke liye taiyaar hain ya nahi.\n\n` +
      `Agar woh solar lagwate hain, toh aapko *₹3,000 refer bonus* seedhe aapke account mein milega. ` +
      `Iske liye hamari team aapse account number aur baaki details le legi.\n\n` +
      `Koi bhi sawaal ho toh call karein: 📞 ${PHONE_DISPLAY}\n\n` +
      `*Kailash Solar – Meerut's No. 1 Solar Company.*`,
  },
};

type Kind = "ask lang" | "ask name" | "ask phone" | "done";
type Step = { kind: Kind; at: number; lang: Lang; friend?: string };

function stepTitle(kind: Kind, lang: Lang, friend = "", extra = ""): string {
  const tail = [lang, friend, extra].filter(Boolean).join(" | ");
  return `${PREFIX}${kind} @${new Date().toISOString()} | ${tail}`.slice(0, 120);
}

export function parseStep(title: string): Step | null {
  if (!title.startsWith(PREFIX)) return null;
  const m = title.slice(PREFIX.length).match(/^(ask lang|ask name|ask phone|done) @(\S+)(?: \| (.*))?$/);
  if (!m) return null;
  const at = Date.parse(m[2]);
  if (!Number.isFinite(at)) return null;
  const parts = (m[3] || "").split(" | ");
  const hasLang = parts[0] === "hi" || parts[0] === "en" || parts[0] === "hg";
  const lang: Lang = parts[0] === "hi" || parts[0] === "hg" ? parts[0] : "en";
  const friend = m[1] === "ask phone" ? (hasLang ? parts[1] : parts[0]) || "" : undefined;
  return { kind: m[1] as Kind, at, lang, friend };
}

/** "Hindi"/"हिंदी" or "English" typed instead of tapping a button. */
export function langFromText(text: string): Lang | null {
  const t = text.trim().toLowerCase();
  if (/^(hindi|हिंदी|हिन्दी)$/.test(t)) return "hi";
  if (/^(english|eng|अंग्रेज़ी|अंग्रेजी)$/.test(t)) return "en";
  return null;
}
const hasDevanagari = (text: string) => /[ऀ-ॿ]/.test(text);

/** Indian mobile number from free text (accepts +91 / 0 prefixes, spaces, dashes). */
export function extractIndianMobile(text: string): string | null {
  const digits = text.replace(/\D/g, "");
  const m = digits.match(/(?:91|0)?([6-9]\d{9})$/) || digits.match(/([6-9]\d{9})/);
  return m ? m[1] : null;
}

/** A friend's name: letters only (Hindi or English), trimmed, max 40 chars. */
export function cleanFriendName(text: string): string {
  return text.replace(/[^A-Za-zऀ-ॿ\s.]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}

async function customerLeadId(fromPhone: string, profileName: string): Promise<string | null> {
  const lead = await findZohoLeadByPhone(fromPhone);
  if (lead?.id) return lead.id;
  try {
    return await createZohoLead({
      Last_Name: profileName || "WhatsApp customer",
      Full_Name: profileName || "WhatsApp customer",
      Phone: `+${fromPhone}`,
      Lead_Source: "Referral program – existing customer",
      Description: `Created by the ₹3,000 referral chat on ${istNowString()} (customer tapped "Refer a Friend").`,
    });
  } catch (err) {
    console.error("[Referral] could not create customer lead:", err);
    return null;
  }
}

function latestStep(titles: string[]): Step | null {
  return (
    titles
      .map(parseStep)
      .filter((x): x is Step => Boolean(x))
      .sort((a, b) => b.at - a.at)[0] || null
  );
}

/** Customer tapped "Refer a Friend": one tap to pick English or हिंदी. */
export async function startReferral(fromPhone: string, profileName: string): Promise<void> {
  const r = await sendWhatsappButtons(fromPhone, LANG_PICKER, [
    { id: LANG_BUTTON_IDS.en, title: "English" },
    { id: LANG_BUTTON_IDS.hi, title: "हिंदी" },
  ]);
  if (!r.ok) {
    // Buttons not delivered: fall back to the name question in both languages.
    console.error("[Referral] language buttons failed:", r.error);
    await sendWhatsappText(fromPhone, `${REFERRAL_MESSAGES.en.askName}\n\n${REFERRAL_MESSAGES.hi.askName}`);
  }
  if (!hasZohoCredentials()) return;
  const leadId = await customerLeadId(fromPhone, profileName);
  if (leadId) await addNoteToZohoLead(leadId, stepTitle(r.ok ? "ask lang" : "ask name", "en"), `Referral chat started on ${istNowString()}.`);
}

/** Customer tapped the English / हिंदी button (or typed it). */
export async function chooseReferralLanguage(fromPhone: string, lang: Lang, profileName: string): Promise<void> {
  await sendWhatsappText(fromPhone, REFERRAL_MESSAGES[lang].askName);
  if (!hasZohoCredentials()) return;
  const leadId = await customerLeadId(fromPhone, profileName);
  if (leadId) await addNoteToZohoLead(leadId, stepTitle("ask name", lang), `Language: ${LANG_NAME[lang]} (${istNowString()}).`);
}

/**
 * Handles a normal text message if this customer is in the middle of the referral chat.
 * Returns true when the message was part of the referral chat (caller should stop there).
 */
export async function continueReferral(
  fromPhone: string,
  text: string,
  profileName: string,
  /** The customer's lead and note titles, already read by the webhook (saves two slow CRM calls). */
  lead: { id: string; noteTitles: string[] }
): Promise<boolean> {
  const step = latestStep(lead.noteTitles);
  if (!step || step.kind === "done" || Date.now() - step.at > STEP_TTL_HOURS * 3600_000) return false;

  if (step.kind === "ask lang") {
    // Typed instead of tapping: "Hindi"/"English" picks the language; anything else is taken as the name.
    const picked = langFromText(text);
    if (picked) {
      await chooseReferralLanguage(fromPhone, picked, profileName);
      return true;
    }
    return handleName(lead.id, fromPhone, profileName, text, hasDevanagari(text) ? "hi" : "en");
  }

  if (step.kind === "ask name") return handleName(lead.id, fromPhone, profileName, text, step.lang);

  // step.kind === "ask phone"
  const phone = extractIndianMobile(text);
  if (!phone) {
    await sendWhatsappText(fromPhone, REFERRAL_MESSAGES[step.lang].badPhone);
    return true;
  }
  await finishReferral(lead.id, fromPhone, profileName, step.friend || "Friend", phone, step.lang);
  return true;
}

async function handleName(leadId: string, fromPhone: string, profileName: string, text: string, lang: Lang): Promise<boolean> {
  const phoneInText = extractIndianMobile(text);
  const name = cleanFriendName(text);
  if (!name) {
    await sendWhatsappText(fromPhone, REFERRAL_MESSAGES[lang].askName);
    return true;
  }
  if (phoneInText) {
    // Sent name and number together: finish straight away.
    await finishReferral(leadId, fromPhone, profileName, name, phoneInText, lang);
    return true;
  }
  // Together, so the customer doesn't wait for the CRM.
  await Promise.all([
    sendWhatsappText(fromPhone, REFERRAL_MESSAGES[lang].askPhone(name)),
    addNoteToZohoLead(leadId, stepTitle("ask phone", lang, name), `Friend's name: ${name} (${istNowString()}).`),
  ]);
  return true;
}

async function finishReferral(customerLeadIdValue: string, fromPhone: string, profileName: string, friend: string, friendPhone: string, lang: Lang) {
  // Thank them first; saving, email and the team alert follow.
  await sendWhatsappText(fromPhone, REFERRAL_MESSAGES[lang].thanks(friend));
  const now = istNowString();
  const referrer = `${profileName || "Customer"} (+${fromPhone})`;
  let friendLeadNote = "";
  let friendLeadId: string | undefined;
  try {
    const existing = await findZohoLeadByPhone(`91${friendPhone}`);
    if (existing?.id) {
      friendLeadId = existing.id;
      await addNoteToZohoLead(existing.id, `Referral: referred by ${profileName || "customer"}`, `Referred again via WhatsApp on ${now} by ${referrer}. ₹3,000 bonus to the referrer if installed.`);
      friendLeadNote = "existing lead";
    } else {
      const id = await createZohoLead({
        Last_Name: friend,
        Full_Name: friend,
        Phone: `+91${friendPhone}`,
        Lead_Source: "Referral – WhatsApp",
        Lead_Status: "New",
        Description: `Referred by ${referrer} on ${now} via the ₹3,000 WhatsApp referral offer. Tell them who referred them. If they install, pay the referrer ₹3,000 (take account details on the call).`,
      });
      friendLeadId = id;
      await addNoteToZohoLead(id, `Referral: referred by ${profileName || "customer"}`, `Referrer: ${referrer}\nReferred on: ${now}`);
      friendLeadNote = "new lead";
    }
  } catch (err) {
    console.error("[Referral] could not save the friend in Zoho:", err);
    friendLeadNote = "NOT saved in Zoho";
  }
  await addNoteToZohoLead(
    customerLeadIdValue,
    stepTitle("done", lang, friend, `+91${friendPhone}`),
    `Referred ${friend} (+91${friendPhone}) on ${now}. Friend: ${friendLeadNote}. ₹3,000 bonus if installed.`
  );
  // Email the referral to the lead inboxes (LEAD_EMAIL_TO: sales@ + team Gmail), same as website bookings.
  await sendLeadEmail({
    shortSource: "WhatsApp Referral",
    sourceLines: [
      `Referred by: ${profileName || "Customer"} — +${fromPhone}`,
      `Offer: ₹3,000 referral bonus to the referrer if ${friend} installs solar`,
      `On the call: tell ${friend} that ${profileName || "the customer"} referred them; take the referrer's account details only after installation`,
      `Zoho: friend ${friendLeadNote}`,
      `Referrer chose: ${LANG_NAME[lang]}`,
    ],
    form: "WhatsApp referral chat (Refer a Friend button)",
    name: friend,
    phone: `91${friendPhone}`,
    message: `Referrer: ${profileName || "Customer"} (+${fromPhone})`,
    submittedAt: now,
    leadId: friendLeadId,
  });
  await sendTeamLeadAlert({
    name: friend,
    phone: `91${friendPhone}`,
    message: `Referred by ${referrer}`,
    source: `Referral – ₹3,000 offer (call ${friend} and say ${profileName || "the customer"} referred them; ask referrer's account on call)`,
  });
}
