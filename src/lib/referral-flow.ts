/**
 * ₹3,000 referral chat on WhatsApp (owner's flow, 12 Dec 2026):
 *   customer taps "Refer a Friend" → we ask the friend's NAME → then the friend's PHONE →
 *   we thank them in Hindi, create the friend as a Zoho lead ("Referral – WhatsApp") and alert the team.
 *
 * The step is remembered as a note title on the referring customer's Zoho lead (no database on this site):
 *   "Referral – ask name @<ISO time>"           waiting for the friend's name
 *   "Referral – ask phone @<ISO time> | <name>" waiting for the friend's phone
 *   "Referral – done @<ISO time> | …"           finished
 * A step older than STEP_TTL_HOURS is ignored, so a half-finished chat never hijacks later messages.
 * Bank/account details are NOT collected on WhatsApp; the team asks for them on the call.
 */
import { addNoteToZohoLead, createZohoLead, fetchLeadNoteTitles, findZohoLeadByPhone, hasZohoCredentials } from "@/lib/zoho";
import { sendTeamLeadAlert, sendWhatsappText } from "@/lib/whatsapp";
import { istNowString } from "@/lib/env";
import { sendLeadEmail } from "@/lib/lead-email";

const PREFIX = "Referral – ";
const STEP_TTL_HOURS = 48;
const PHONE_DISPLAY = "8-999-999-654";

// Every message is in English first, then Hindi, so each customer can read the one they know.
export const REFERRAL_MESSAGES = {
  askName:
    "Thank you! 🙏\nPlease type the *name* of the person you want to refer.\n\n" +
    "धन्यवाद! 🙏\nआप जिसे refer करना चाहते हैं, कृपया उनका *नाम* लिखें।",
  askPhone: (friend: string) =>
    `Great! 👍\nNow please type *${friend}*'s *mobile number*.\n\n` +
    `बढ़िया! 👍\nअब *${friend}* जी का *मोबाइल नंबर* लिखें।`,
  badPhone:
    "Please type a correct *10-digit* mobile number. 🙏\n\n" +
    "कृपया *10 अंकों* का सही मोबाइल नंबर लिखें। 🙏",
  thanks: (friend: string) =>
    `Thank you for your referral! 🙏\n` +
    `We will contact *${friend}* and let you know if they are ready to get solar. ` +
    `If they get solar installed, you will get a *₹3,000 referral bonus* directly in your account. ` +
    `Our team will ask you for your account number and other details.\n` +
    `Any questions? Call us: 📞 ${PHONE_DISPLAY}\n\n` +
    `आपके referral के लिए धन्यवाद! 🙏\n` +
    `हम *${friend}* जी से संपर्क करेंगे और आपको बताएंगे कि वो solar लगवाने के लिए तैयार हैं या नहीं। ` +
    `अगर वो solar लगवाते हैं, तो आपको *₹3,000 refer bonus* सीधे आपके account में मिलेगा। ` +
    `इसके लिए हमारी team आपसे आपका account number और बाकी details ले लेगी।\n` +
    `कोई भी सवाल हो तो हमें call करें: 📞 ${PHONE_DISPLAY}\n\n` +
    `*Kailash Solar – Meerut's No. 1 Solar Company.*`,
};

type Step = { kind: "ask name" | "ask phone" | "done"; at: number; friend?: string };

function stepTitle(kind: Step["kind"], friend = "", extra = ""): string {
  const tail = [friend, extra].filter(Boolean).join(" | ");
  return `${PREFIX}${kind} @${new Date().toISOString()}${tail ? ` | ${tail}` : ""}`.slice(0, 120);
}

export function parseStep(title: string): Step | null {
  if (!title.startsWith(PREFIX)) return null;
  const m = title.slice(PREFIX.length).match(/^(ask name|ask phone|done) @(\S+)(?: \| (.*))?$/);
  if (!m) return null;
  const at = Date.parse(m[2]);
  if (!Number.isFinite(at)) return null;
  const friend = m[1] === "ask phone" ? (m[3] || "").split(" | ")[0] : undefined;
  return { kind: m[1] as Step["kind"], at, friend };
}

/** Indian mobile number from free text (accepts +91 / 0 prefixes, spaces, dashes). */
export function extractIndianMobile(text: string): string | null {
  const digits = text.replace(/\D/g, "");
  const m = digits.match(/(?:91|0)?([6-9]\d{9})$/) || digits.match(/([6-9]\d{9})/);
  return m ? m[1] : null;
}

/** A friend's name: letters only (Hindi or English), trimmed, max 40 chars. */
export function cleanFriendName(text: string): string {
  // Keep Hindi (Devanagari) and English letters, spaces and dots.
  return text.replace(/[^A-Za-z\u0900-\u097F\s.]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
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

/** Customer tapped "Refer a Friend": ask for the friend's name. */
export async function startReferral(fromPhone: string, profileName: string): Promise<void> {
  await sendWhatsappText(fromPhone, REFERRAL_MESSAGES.askName);
  if (!hasZohoCredentials()) return;
  const leadId = await customerLeadId(fromPhone, profileName);
  if (leadId) await addNoteToZohoLead(leadId, stepTitle("ask name"), `Asked for the friend's name on ${istNowString()}.`);
}

/**
 * Handles a normal text message if this customer is in the middle of the referral chat.
 * Returns true when the message was part of the referral chat (caller should stop there).
 */
export async function continueReferral(fromPhone: string, text: string, profileName: string): Promise<boolean> {
  if (!hasZohoCredentials()) return false;
  const lead = await findZohoLeadByPhone(fromPhone);
  if (!lead?.id) return false;
  // Use the LATEST referral step by its timestamp (Zoho's note order isn't reliable).
  const titles = await fetchLeadNoteTitles(lead.id);
  const step =
    titles
      .map(parseStep)
      .filter((x): x is Step => Boolean(x))
      .sort((a, b) => b.at - a.at)[0] || null;
  if (!step || step.kind === "done" || Date.now() - step.at > STEP_TTL_HOURS * 3600_000) return false;

  if (step.kind === "ask name") {
    const phoneInText = extractIndianMobile(text);
    const name = cleanFriendName(text);
    if (!name) {
      await sendWhatsappText(fromPhone, REFERRAL_MESSAGES.askName);
      return true;
    }
    if (phoneInText) {
      // Sent name and number together: finish straight away.
      await finishReferral(lead.id, fromPhone, profileName, name, phoneInText);
      return true;
    }
    await addNoteToZohoLead(lead.id, stepTitle("ask phone", name), `Friend's name: ${name} (${istNowString()}).`);
    await sendWhatsappText(fromPhone, REFERRAL_MESSAGES.askPhone(name));
    return true;
  }

  // step.kind === "ask phone"
  const phone = extractIndianMobile(text);
  if (!phone) {
    await sendWhatsappText(fromPhone, REFERRAL_MESSAGES.badPhone);
    return true;
  }
  await finishReferral(lead.id, fromPhone, profileName, step.friend || "Friend", phone);
  return true;
}

async function finishReferral(customerLeadIdValue: string, fromPhone: string, profileName: string, friend: string, friendPhone: string) {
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
    stepTitle("done", friend, `+91${friendPhone}`),
    `Referred ${friend} (+91${friendPhone}) on ${now}. Friend: ${friendLeadNote}. ₹3,000 bonus if installed.`
  );
  await sendWhatsappText(fromPhone, REFERRAL_MESSAGES.thanks(friend));
  // Email the referral to the lead inboxes (LEAD_EMAIL_TO: sales@ + team Gmail), same as website bookings.
  await sendLeadEmail({
    shortSource: "WhatsApp Referral",
    sourceLines: [
      `Referred by: ${profileName || "Customer"} — +${fromPhone}`,
      `Offer: ₹3,000 referral bonus to the referrer if ${friend} installs solar`,
      `On the call: tell ${friend} that ${profileName || "the customer"} referred them; take the referrer's account details only after installation`,
      `Zoho: friend ${friendLeadNote}`,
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
