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
import { referralTask, sendLeadEmail } from "@/lib/lead-email";

const PREFIX = "Referral – ";
const STEP_TTL_HOURS = 48;
const PHONE_DISPLAY = "8-999-999-654";

export type Lang = "en" | "hi" | "hg"; // hg = Hinglish
export const LANG_NAME: Record<Lang, string> = { en: "English", hi: "Hindi", hg: "Hinglish" };
export const LANG_BUTTON_IDS = { en: "ref_lang_en", hi: "ref_lang_hi", hg: "ref_lang_hg" } as const;

/** First message: one tap to pick the language (shown in both, so anyone can read it). */
export const LANG_PICKER = "Please choose your language 👇\nकृपया अपनी भाषा चुनें 👇";

// After the choice, every message is ONLY in the chosen language.
export const REFERRAL_MESSAGES: Record<
  Lang,
  {
    askName: string;
    askPhone: (f: string) => string;
    badPhone: string;
    confirm: (f: string, phone: string) => string;
    yes: string;
    no: string;
    tapToConfirm: string;
    cancelled: string;
    earlier: (list: string, n: number) => string;
    alreadyReferred: (f: string) => string;
    thanks: (f: string) => string;
  }
> = {
  en: {
    askName:
      "Thank you! 🙏\n\n⚠️ *Please note:* refer only someone *you know personally* who *wants solar* at their home. " +
      "Please *tell them first* that our team will call them.\n\n💰 You get ₹3,000 *only if they install solar* at their home. We do not pay anything just for sharing a number.\n\n" +
      "Please type the *name* of the person you want to refer.",
    askPhone: (f) => `Great! 👍\nNow please type *${f}*'s *mobile number*.`,
    badPhone: "Please type a correct *10-digit* mobile number. 🙏",
    confirm: (f, phone) =>
      `Please confirm 👇\n\n👤 *${f}* – ${phone}\n\n✅ ${f} knows you\n✅ ${f} wants solar at home\n✅ You have told ${f} that we will call\n\n💰 ₹3,000 only if ${f} installs solar.\n\nIs this correct?`,
    yes: "✅ Yes, confirm",
    no: "❌ No, cancel",
    tapToConfirm: "Please tap *✅ Yes, confirm* or *❌ No, cancel* above. 🙏",
    cancelled: "No problem! 🙏 We have not saved this number.\nPlease refer only someone who knows you and wants solar.",
    earlier: (list, n) => `📝 You have already referred: ${list}\nThis will be your referral number *${n}*.`,
    alreadyReferred: (f) =>
      `Thank you so much for thinking of us! 🙏\n\n✅ *${f}* is already registered with us, so you don't need to send it again.\nOur team will contact them soon.`,
    thanks: (f) =>
      `Thank you for your referral! 🙏\n\n` +
      `We will contact *${f}* and let you know if they are ready to get solar.\n\n` +
      `If they get solar installed, you will get a *₹3,000 referral bonus* directly in your account. ` +
      `Our team will ask you for your account number and other details.\n\n` +
      `Any questions? Call us: 📞 ${PHONE_DISPLAY}\n\n` +
      `*Kailash Solar – Meerut's No. 1 Solar Company.*`,
  },
  hi: {
    askName:
      "Thank you! 🙏\n\n⚠️ *ध्यान दें:* सिर्फ़ उन्हीं को refer करें जिन्हें आप *खुद जानते हैं* और जो अपने घर पर *सोलर लगवाना चाहते हैं*। " +
      "उन्हें *पहले बता दें* कि हमारी टीम उन्हें call करेगी।\n\n💰 ₹3,000 *तभी मिलेगा जब वो अपने घर पर सोलर लगवाएंगे*। सिर्फ़ नंबर देने के कोई पैसे नहीं मिलते।\n\n" +
      "आप जिसे refer करना चाहते हैं, कृपया उनका *नाम* लिखें।",
    askPhone: (f) => `बढ़िया! 👍\nअब *${f}* जी का *मोबाइल नंबर* लिखें।`,
    badPhone: "कृपया *10 अंकों* का सही मोबाइल नंबर लिखें। 🙏",
    confirm: (f, phone) =>
      `कृपया पक्का करें 👇\n\n👤 *${f}* – ${phone}\n\n✅ ${f} जी आपको जानते हैं\n✅ ${f} जी घर पर सोलर लगवाना चाहते हैं\n✅ आपने ${f} जी को बता दिया है कि हम call करेंगे\n\n💰 ₹3,000 तभी, जब ${f} जी सोलर लगवाएंगे।\n\nक्या यह सही है?`,
    yes: "✅ हाँ, पक्का",
    no: "❌ नहीं, रद्द करें",
    tapToConfirm: "कृपया ऊपर *✅ हाँ, पक्का* या *❌ नहीं, रद्द करें* दबाएं। 🙏",
    cancelled: "कोई बात नहीं! 🙏 हमने यह नंबर सेव नहीं किया है।\nकृपया सिर्फ़ उन्हीं को refer करें जो आपको जानते हैं और सोलर लगवाना चाहते हैं।",
    earlier: (list, n) => `📝 आप पहले ये refer कर चुके हैं: ${list}\nयह आपका *${n}वाँ* referral होगा।`,
    alreadyReferred: (f) =>
      `हमें याद रखने के लिए आपका बहुत-बहुत धन्यवाद! 🙏\n\n✅ *${f}* जी पहले से हमारे पास रजिस्टर हैं, इसलिए दोबारा भेजने की ज़रूरत नहीं है।\nहमारी टीम जल्द ही उनसे संपर्क करेगी।`,
    thanks: (f) =>
      `Thank you for your referral! 🙏\n\n` +
      `हम *${f}* जी से संपर्क करेंगे और आपको बताएंगे कि वो solar लगवाने के लिए तैयार हैं या नहीं।\n\n` +
      `अगर वो solar लगवाते हैं, तो आपको *₹3,000 refer bonus* सीधे आपके account में मिलेगा। ` +
      `इसके लिए हमारी team आपसे आपका account number और बाकी details ले लेगी।\n\n` +
      `कोई भी सवाल हो तो हमें call करें: 📞 ${PHONE_DISPLAY}\n\n` +
      `*Kailash Solar – Meerut's No. 1 Solar Company.*`,
  },
  hg: {
    askName:
      "Thank you! 🙏\n\n⚠️ *Dhyan dein:* sirf unhi ko refer karein jinhe aap *khud jaante hain* aur jo apne ghar par *solar lagwana chahte hain*. " +
      "Unhe *pehle bata dein* ki hamari team unhe call karegi.\n\n💰 ₹3,000 *tabhi milega jab woh apne ghar par solar lagwayenge*. Sirf number dene ke koi paise nahi milte.\n\n" +
      "Aap jise refer karna chahte hain, unka *naam* likhein.",
    askPhone: (f) => `Badhiya! 👍\nAb *${f}* ji ka *mobile number* likhein.`,
    badPhone: "Kripya *10 digit* ka sahi mobile number likhein. 🙏",
    confirm: (f, phone) =>
      `Kripya pakka karein 👇\n\n👤 *${f}* – ${phone}\n\n✅ ${f} ji aapko jaante hain\n✅ ${f} ji ghar par solar lagwana chahte hain\n✅ Aapne ${f} ji ko bata diya hai ki hum call karenge\n\n💰 ₹3,000 tabhi, jab ${f} ji solar lagwayenge.\n\nKya yeh sahi hai?`,
    yes: "✅ Haan, pakka",
    no: "❌ Nahi, cancel",
    tapToConfirm: "Kripya upar *✅ Haan, pakka* ya *❌ Nahi, cancel* dabayein. 🙏",
    cancelled: "Koi baat nahi! 🙏 Humne yeh number save nahi kiya hai.\nKripya sirf unhi ko refer karein jo aapko jaante hain aur solar lagwana chahte hain.",
    earlier: (list, n) => `📝 Aap pehle yeh refer kar chuke hain: ${list}\nYeh aapka referral number *${n}* hoga.`,
    alreadyReferred: (f) =>
      `Humein yaad rakhne ke liye aapka bahut-bahut shukriya! 🙏\n\n✅ *${f}* ji pehle se hamare paas registered hain, isliye dobara bhejne ki zaroorat nahi hai.\nHamari team jald hi unse sampark karegi.`,
    thanks: (f) =>
      `Thank you for your referral! 🙏\n\n` +
      `Hum *${f}* ji se baat karenge aur aapko batayenge ki woh solar lagwane ke liye taiyaar hain ya nahi.\n\n` +
      `Agar woh solar lagwate hain, toh aapko *₹3,000 refer bonus* seedhe aapke account mein milega. ` +
      `Iske liye hamari team aapse account number aur baaki details le legi.\n\n` +
      `Koi bhi sawaal ho toh call karein: 📞 ${PHONE_DISPLAY}\n\n` +
      `*Kailash Solar – Meerut's No. 1 Solar Company.*`,
  },
};

type Kind = "ask lang" | "ask name" | "ask phone" | "confirm" | "done";
type Step = { kind: Kind; at: number; lang: Lang; friend?: string; phone?: string };

/** "Yes / No" buttons after the friend's number: nothing is saved or sent to the team without "Yes". */
export const CONFIRM_BUTTON_IDS = { yes: "ref_confirm_yes", no: "ref_confirm_no" } as const;

function stepTitle(kind: Kind, lang: Lang, friend = "", extra = ""): string {
  const tail = [lang, friend, extra].filter(Boolean).join(" | ");
  return `${PREFIX}${kind} @${new Date().toISOString()} | ${tail}`.slice(0, 120);
}

export function parseStep(title: string): Step | null {
  if (!title.startsWith(PREFIX)) return null;
  const m = title.slice(PREFIX.length).match(/^(ask lang|ask name|ask phone|confirm|done) @(\S+)(?: \| (.*))?$/);
  if (!m) return null;
  const at = Date.parse(m[2]);
  if (!Number.isFinite(at)) return null;
  const parts = (m[3] || "").split(" | ");
  const hasLang = parts[0] === "hi" || parts[0] === "en" || parts[0] === "hg";
  const lang: Lang = parts[0] === "hi" || parts[0] === "hg" ? parts[0] : "en";
  const friend = m[1] === "ask phone" || m[1] === "confirm" ? (hasLang ? parts[1] : parts[0]) || "" : undefined;
  const phone = m[1] === "confirm" ? (parts[hasLang ? 2 : 1] || "").replace(/\D/g, "").slice(-10) || undefined : undefined;
  return { kind: m[1] as Kind, at, lang, friend, phone };
}

/** "Hindi"/"हिंदी" or "English" typed instead of tapping a button. */
export function langFromText(text: string): Lang | null {
  const t = text.trim().toLowerCase();
  if (/^(hindi|हिंदी|हिन्दी)$/.test(t)) return "hi";
  if (/^(english|eng|अंग्रेज़ी|अंग्रेजी)$/.test(t)) return "en";
  if (/^(hinglish|हिंग्लिश)$/.test(t)) return "hg";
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
    { id: LANG_BUTTON_IDS.hg, title: "Hinglish" },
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
    return handleName(lead.id, fromPhone, profileName, text, hasDevanagari(text) ? "hi" : "en", lead.noteTitles);
  }

  if (step.kind === "ask name") return handleName(lead.id, fromPhone, profileName, text, step.lang, lead.noteTitles);

  if (step.kind === "confirm") {
    // Only a tap confirms; typed words get the reminder (a new number replaces the old one).
    const phone = extractIndianMobile(text);
    if (phone) {
      await askConfirm(lead.id, fromPhone, step.friend || "Friend", phone, step.lang, lead.noteTitles);
      return true;
    }
    await sendWhatsappText(fromPhone, REFERRAL_MESSAGES[step.lang].tapToConfirm);
    return true;
  }

  // step.kind === "ask phone"
  const phone = extractIndianMobile(text);
  if (!phone) {
    await sendWhatsappText(fromPhone, REFERRAL_MESSAGES[step.lang].badPhone);
    return true;
  }
  await askConfirm(lead.id, fromPhone, step.friend || "Friend", phone, step.lang, lead.noteTitles);
  return true;
}

/** Shows the friend's name and number with Yes / No buttons (owner's rule: no random numbers). */
async function askConfirm(leadId: string, fromPhone: string, friend: string, phone: string, lang: Lang, titles: string[]) {
  const m = REFERRAL_MESSAGES[lang];
  const shown = (p: string) => `${p.slice(0, 5)} ${p.slice(5)}`;
  // Referring again (an hour or days later) is fine; the customer sees whom they already referred.
  const earlier = earlierReferrals(titles);
  if (earlier.some((r) => r.phone === phone)) {
    await Promise.all([
      sendWhatsappText(fromPhone, m.alreadyReferred(friend)),
      addNoteToZohoLead(leadId, stepTitle("done", lang, friend, "already referred"), `Tried to refer ${friend} (+91${phone}) again – already referred.`),
    ]);
    return;
  }
  const before = earlier.length ? `\n\n${m.earlier(earlier.map((r) => `${r.friend} (${shown(r.phone)})`).join(", "), earlier.length + 1)}` : "";
  await Promise.all([
    sendWhatsappButtons(fromPhone, withEarlier(m.confirm(friend, shown(phone)), before), [
      { id: CONFIRM_BUTTON_IDS.yes, title: m.yes },
      { id: CONFIRM_BUTTON_IDS.no, title: m.no },
    ]),
    addNoteToZohoLead(leadId, stepTitle("confirm", lang, friend, `+91${phone}`), `Waiting for the customer to confirm ${friend} (+91${phone}) – ${istNowString()}.`),
  ]);
}

/** Puts the "already referred" lines just above the final question. */
function withEarlier(confirm: string, before: string): string {
  if (!before) return confirm;
  const parts = confirm.split("\n\n");
  const question = parts.pop();
  return `${parts.join("\n\n")}${before}\n\n${question}`;
}

/** Friends this customer already referred and confirmed (newest last). */
function earlierReferrals(titles: string[]): Array<{ friend: string; phone: string }> {
  const out: Array<{ friend: string; phone: string; at: number }> = [];
  for (const t of titles) {
    const m = t.match(/^Referral – done @(\S+) \| (?:en|hi|hg) \| (.*?) \| \+91(\d{10})$/);
    if (m && !out.some((r) => r.phone === m[3])) out.push({ friend: m[2], phone: m[3], at: Date.parse(m[1]) });
  }
  return out.sort((a, b) => a.at - b.at).map(({ friend, phone }) => ({ friend, phone }));
}

/** True while the customer still has to tap Yes / No for a referred friend. */
export function waitingForReferralConfirm(noteTitles: string[]): boolean {
  const step = latestStep(noteTitles);
  return Boolean(step && step.kind === "confirm" && Date.now() - step.at < STEP_TTL_HOURS * 3600_000);
}

/** Customer tapped Yes / No under the friend's details. Returns true when it was handled. */
export async function confirmReferral(
  fromPhone: string,
  buttonId: string,
  profileName: string,
  lead: { id: string; noteTitles: string[] }
): Promise<boolean> {
  const step = latestStep(lead.noteTitles);
  if (!step || step.kind !== "confirm" || !step.phone || Date.now() - step.at > STEP_TTL_HOURS * 3600_000) return false;
  if (buttonId === CONFIRM_BUTTON_IDS.yes) {
    await finishReferral(lead.id, fromPhone, profileName, step.friend || "Friend", step.phone, step.lang);
  } else {
    await Promise.all([
      sendWhatsappText(fromPhone, REFERRAL_MESSAGES[step.lang].cancelled),
      addNoteToZohoLead(lead.id, stepTitle("done", step.lang, step.friend, "cancelled"), `Customer cancelled the referral of ${step.friend} (+91${step.phone}).`),
    ]);
  }
  return true;
}

async function handleName(leadId: string, fromPhone: string, profileName: string, text: string, lang: Lang, titles: string[]): Promise<boolean> {
  const phoneInText = extractIndianMobile(text);
  const name = cleanFriendName(text);
  if (!name) {
    await sendWhatsappText(fromPhone, REFERRAL_MESSAGES[lang].askName);
    return true;
  }
  if (phoneInText) {
    // Sent name and number together: straight to the Yes / No check.
    await askConfirm(leadId, fromPhone, name, phoneInText, lang, titles);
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
  const now = istNowString();
  // Someone we already have (a lead, customer or earlier referral): no second lead and no second email.
  const known = await findZohoLeadByPhone(`91${friendPhone}`).catch(() => null);
  if (known?.id) {
    await Promise.all([
      sendWhatsappText(fromPhone, REFERRAL_MESSAGES[lang].alreadyReferred(friend)),
      addNoteToZohoLead(known.id, `Referral: also referred by ${profileName || "customer"}`, `Referred again via WhatsApp on ${now} by ${profileName || "Customer"} (+${fromPhone}). Already in Zoho, so no new email.`),
      addNoteToZohoLead(customerLeadIdValue, stepTitle("done", lang, friend, "already registered"), `${friend} (+91${friendPhone}) was already in Zoho – no new email (${now}).`),
    ]);
    return;
  }
  // Thank them first; saving, email and the team alert follow.
  await sendWhatsappText(fromPhone, REFERRAL_MESSAGES[lang].thanks(friend));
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
    shortSource: "Referral",
    ...referralTask(friend, profileName || "a customer"),
    name: friend,
    phone: `91${friendPhone}`,
    note: `${profileName || "The customer"} (${fromPhone.slice(-10)}) gets ₹3,000 if ${friend} installs`,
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
