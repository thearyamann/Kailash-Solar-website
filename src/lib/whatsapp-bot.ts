/**
 * WhatsApp auto-reply bot (owner's request, 12 Dec 2026): nobody operates the WhatsApp number, so every
 * customer message gets an instant answer here.
 *
 *  - First contact: [English] / [हिंदी] / [Hinglish] buttons. Whatever the customer asked in that first message is
 *    answered right after they pick (it is remembered as the "pending" intent).
 *  - No question when the language is already clear: Hindi script → Hindi; Roman Hindi ("kitna kharcha aayega"),
 *    or a tap on one of our Hinglish template buttons → Hinglish; an English sentence → English.
 *  - After that: the main menu (a WhatsApp list) and answers in the chosen language only.
 *  - Every answer ends with tap buttons, so the chat never dead-ends.
 *
 * State lives in Zoho note titles on the customer's lead (no database on this site):
 *   "Bot – lang @<ISO> | hi"                 chosen language
 *   "Bot – ask lang @<ISO> | <intent>"       language buttons sent; <intent> to answer after the choice
 *   "Bot – ask area @<ISO> | hi"             we asked for their area / PIN code for a site visit
 * The referral chat's notes ("Referral – … | hi") also count as a language choice.
 * Without Zoho, an in-memory map is used (best effort).
 */
import { addNoteToZohoLead, updateZohoLead } from "@/lib/zoho";
import { greetingName, isTemplateApproved, sendWhatsappButtons, sendWhatsappLink, sendWhatsappList, sendWhatsappTemplate, sendWhatsappText, type SendResult } from "@/lib/whatsapp";
import { istNowString } from "@/lib/env";
import type { Nudge, StatusKind } from "@/lib/engage";
import { CONFIRM_AGAIN_H, emailedWithin } from "@/lib/lead-email";
import { LEAD_STATUS } from "@/lib/lead-status";

/** "hg" = Hinglish (Hindi in English letters). Picked automatically from their writing, or chosen with the button. */
export type Lang = "en" | "hi" | "hg";
export type Intent =
  | "greeting"
  | "menu"
  | "visit"
  | "price"
  | "emi"
  | "refer"
  | "call"
  | "office"
  | "interested"
  | "thanks"
  | "area"
  | "voice"
  | "media"
  | "location"
  | "optout"
  | "change_lang"
  | "visit_yes"
  | "visit_again"
  | "call_again"
  | "go_visit"
  | "go_call"
  | "reopen"
  | "contact_card"
  | "unsupported"
  | "warranty"
  | "netmeter"
  | "service"
  | "battery"
  | "support"
  /** Tapped a button under the "enquiry closed" message (both mean: yes, keep it closed). */
  | "close_ok"
  | "unknown";

export const BOT_LANG_IDS = { en: "bot_lang_en", hi: "bot_lang_hi", hg: "bot_lang_hg" } as const;
const PHONE = "8-999-999-654";
/** Main number (calls + WhatsApp), used by people. Files, locations and anything the bot can't handle go there. */
const MAIN_WHATSAPP = "918999999654";
const SITE = "https://www.kailashsolar.com";
const MAPS = "https://www.google.com/maps/search/?api=1&query=Kailash+Solar+Shatabdi+Nagar+Meerut";
const PREFIX = "Bot – ";
const AREA_TTL_HOURS = 24;
const ASK_LANG_TTL_HOURS = 48;

// ---------------------------------------------------------------------------------------------
// Words → intent
// ---------------------------------------------------------------------------------------------

const RX = {
  optout: /^\s*(stop|unsubscribe|band karo|mat bhejo|no more messages|बंद करो|मत भेजो)\s*[.!]*\s*$/i,
  langHi: /^\s*(hindi|हिंदी|हिन्दी)\s*[.!]*\s*$/i,
  langEn: /^\s*(english|eng|अंग्रेज़ी|अंग्रेजी|इंग्लिश)\s*[.!]*\s*$/i,
  langHg: /^\s*(hinglish|hindi\s*(\+|\/|&|and|aur)\s*english|हिंग्लिश)\s*[.!]*\s*$/i,
  thanks:
    /^\s*((ok+|okay|okk+|k|thanks?|thank\s*you|thanku|thx|ty|sir|ji|dhanyava?a?d|shukriya|th[ie]+k\s*hai|done|nice|good|great|👍+|🙏+|धन्यवाद|शुक्रिया|ठीक\s*है|ओके|जी)[\s,.!🙏👍]*)+$/i,
  greeting:
    /^\s*(hi+|hii+|hello+|helo|hlo|hey+|namaste|namaskar|ram\s*ram|radhe\s*radhe|jai\s*shree\s*ram|good\s*(morning|afternoon|evening)|नमस्ते|नमस्कार|हेलो|हाय|राम\s*राम|menu|start|मेन्यू)(?=$|[\s,.!?🙏])/i,
  menu: /^\s*(?:📋)?\s*(menu|main\s*menu|(all\s*|saare\s*|sabhi\s*)?options?|(सभी\s*)?विकल्प|मेन्यू|मेनू)\s*[.!]*\s*$/i,
  /** The "All options" button of our templates and campaigns, in any language mix. */
  menuButton: /\boptions?\b|\bmenu\b|विकल्प|मेन्यू/i,
  refer: /refer|reference|रेफर|रेफ़र|(dost|friend|padosi|padoshi|rishtedar|neighbou?r)\b.*\b(ka|ki|ke|number|no\.?|lagwana|chahiye|interested)\b|(दोस्त|पड़ोसी|रिश्तेदार).*(नंबर|लगवाना|चाहिए)/i,
  emi: /\bemi\b|loan|financ|down\s*-?\s*payment|kist|installment|instalment|किस्त|लोन|ईएमआई|डाउन\s*पेमेंट/i,
  price:
    /price|cost|rate|kharch|paisa|paise|rupay|rupee|budget|quotation|quote|subsid|kimat|keemat|daam|kitn[ae]\s*(ka|ki|ke|me|mein|m|lag|pad|aay|aa|rs|rupay|paise|kharch)|कीमत|दाम|खर्च|पैसे|रुपये|सब्सिडी|रेट|कितने\s*(का|में|रुपये|पैसे)|कितना\s*(खर्च|लगेगा|पड़ेगा|आएगा)/i,
  visit:
    /visit|survey|site|book|appointment|aa\s*ja|aaiye|ghar\s*aa|inspection|aake|aa\s*ke|aakar|aa\s*kar|aaoge|aaogey|aaenge|aayenge|aa\s*jao|kab\s*(aa|aay)|(aadmi|engineer|banda|bande|kisi\s*ko|team|technician|insaan)\s*(ko\s*)?(bhej|bhij)|dekh\s*(lo|lijiye|jao|jaiye|ke\s*jao)|(chhat|chat|roof|ghar)\s*(ko\s*)?(dekh|check|naap)|milne\s*aa|विज़िट|विजिट|सर्वे|बुक|आकर|आके|आओगे|आइए|आ\s*जाओ|कब\s*आ|(आदमी|इंजीनियर|किसी\s*को|टीम|बंदा).*भेज|देख\s*(लो|लीजिए|जाओ)|छत\s*(देख|चेक|नाप)|मिलने\s*आ/i,
  office: /address|office|location|where|kaha|kahan|shop|showroom|पता|ऑफिस|कहाँ|कहां|दफ्तर/i,
  call: /call|phone|number|contact|baat|talk|speak|sampark|samprk|ring\s*kar|milna|mil\s*sakt|mulakat|madad|help|baat\s*kar|jaldi\s*(batao|btao|bataiye|bataye|reply|jawab)|कॉल|फोन|फ़ोन|नंबर|बात|संपर्क|मिलना|मदद|कॉन्टैक्ट|कांटेक्ट|कॉन्टेक्ट|जल्दी\s*(बताओ|बताइए|बताएं|जवाब)/i,
  // Existing customer with a problem: a broken part, or the words complaint / repair.
  support:
    /complain|complaint|shikayat|repair|fault|kharab|kharaab|not\s*working|kaam\s*nahi|kam\s*nahi|kaam\s*nhi|nahi\s*chal|nhi\s*chal|not\s*connect|disconnect|no\s*generation|generation\s*(kam|low|nahi|nhi)|(inverter|panel|plant|system|app|wifi|wi-fi|meter)\b.*\b(not|nahi|nhi|band|problem|issue|error|off)\b|शिकायत|खराब|ख़राब|रिपेयर|समस्या|काम\s*नहीं|नहीं\s*चल|(इन्वर्टर|पैनल|प्लांट|सिस्टम|ऐप|वाईफाई|मीटर).*(बंद|नहीं|दिक्कत|प्रॉब्लम)/i,
  warranty: /warrant|guarant|garant|gaurant|वारंटी|गारंटी/i,
  netmeter: /net\s*-?\s*meter|meter\s*(kab|kaise|kitne|lag|chahiye)|bidirection|\bmeter\b|नेट\s*मीटर|मीटर/i,
  service: /\bamc\b|maint[ae]n|servic|cleaning|safai|saaf|सर्विस|मेंटेनेंस|मेंटेनेन्स|सफाई|साफ/i,
  battery: /batter|backup|back\s*up|power\s*cut|light\s*(jaati|jati|chali|kat)|bijli\s*(jaati|jati|chali|kat)|बैटरी|बैकअप|बिजली\s*(जाती|चली|कट)|लाइट\s*(जाती|चली|कट)/i,
  // Monthly bill amounts ("bill 4000 aata hai") get the price & subsidy answer.
  bill: /\bbill\b|बिल/i,
  interestedButton: /interest|yes|haan|ha+n|हाँ|हां|book/i,
  // Typed instead of tapped: the whole message is a "yes" ("yes", "haan ji", "जी हाँ") …
  yesOnly:
    /^(?=.*(yes|yeah|yep|sure|bilkul|haa*n*(?![a-z])|हाँ|हां|बिल्कुल))\s*((yes+|yeah|yep|y|sure|bilkul|haa*n*|ji+|sir|please|plz|ok+|okay|हाँ|हां|जी|बिल्कुल|सर)(?=$|[\s,.!🙏👍])[\s,.!🙏👍]*)+$/i,
  // … or says they want solar ("I'm interested", "solar lagwana hai", "सोलर लगवाना है").
  interestedText:
    /\bint(e)?r(e)?st(ed)?\b|\binterested\b|(solar|panel).*(lag[wv]a(na|ni|ane)|chahiye|chaiye|chahie)|want.*(solar|panel)|इच्छुक|इंटरेस्ट|(सोलर|पैनल).*(लगवान|चाहिए)/i,
  negative: /\b(not|no|nahi|nahin|nhi|nai|don'?t|dont|mat)\b|नहीं|नही|मत(?=$|\s)/i,
  free: /free|muft|मुफ्त|मुफ़्त|फ्री|फ़्री/i,
  pin: /\b2\d{5}\b/,
};

const hasDevanagari = (t: string) => /[ऀ-ॿ]/.test(t);

const HINGLISH_WORDS =
  /\b(kya|kyu|kyun|kyon|kaise|kaisa|kaisi|kitn[aei]|kab|kaha|kahan|kaun|hai|hain|hoga|hogi|chahiye|chaiye|chahie|chahte|lagw?an[aei]|lagwao|lagega|karna|karo|kar|kro|krdo|kardo|krna|karwana|karwani|mujhe|mujhko|mera|mere|meri|hamar[aei]|humar[aei]|hume|humein|aap|aapka|aapki|batao|bataiye|bataye|btao|nahi|nahin|nhi|haan|ha+n|kharcha|kharch|paisa|paise|bijli|ghar|chhat|milega|milegi|bhai|bhaiya|acha|accha|theek|thik|sahi|jaldi|abhi|kal|aaj|bilkul|dijiye|kijiye|lijiye|aaiye)\b/i;
const ENGLISH_WORDS =
  /\b(what|how|when|where|which|who|why|is|are|do|does|can|could|would|will|the|a|an|i|i'm|my|me|we|you|your|want|need|know|tell|give|about|for|much|please|interested)\b/gi;

/** Hindi typed in English letters. */
export const isHinglish = (t: string) => !hasDevanagari(t) && HINGLISH_WORDS.test(t);
/** A clear English sentence (single words like "price?" could be anyone, so they don't count). */
export const isEnglishSentence = (t: string) =>
  !hasDevanagari(t) && !isHinglish(t) && t.trim().split(/\s+/).length >= 3 && (t.match(ENGLISH_WORDS) || []).length >= 2;

const AREA_WORDS =
  /nagar|colony|sector|\bsec\b|road|puram|vihar|enclave|kunj|gali|mohalla|village|gaon|gav|bagh|ganj|pur\b|abad\b|meerut|modinagar|ghaziabad|hapur|baghpat|muzaffarnagar|मेरठ|नगर|कॉलोनी|कालोनी|सेक्टर|रोड|पुरम|विहार|गांव|गाँव|मोहल्ला|गली|बाग|गंज/i;
const NOT_AREA = /\?|nahi|nhi|kya|kaise|kyu|kab|samajh|price|help|नहीं|क्या|कैसे|क्यों|कब|समझ/i;

/** After "Book visit" we ask for their area / PIN: is this reply an area (not a new question)? */
export function looksLikeArea(text: string): boolean {
  const t = text.trim();
  if (RX.pin.test(t)) return true;
  if (NOT_AREA.test(t)) return false;
  if (AREA_WORDS.test(t)) return true;
  // "kal batata hu", "ok ji" … are normal chat, not a place name.
  if (isHinglish(t) || RX.thanks.test(t) || RX.greeting.test(t)) return false;
  return t.split(/\s+/).length <= 3 && /[a-zऀ-ॿ]/i.test(t);
}

/** What the customer wants, from the message type, any tapped button/menu id, and the text. */
export function detectIntent(msg: any, text: string): Intent {
  // A template's button carries our id as its payload.
  const id: string | undefined = msg?.interactive?.button_reply?.id || msg?.interactive?.list_reply?.id || msg?.button?.payload;
  if (id?.startsWith("bot_")) {
    const map: Record<string, Intent> = {
      bot_menu: "menu",
      bot_visit: "visit",
      bot_visit_yes: "visit_yes",
      bot_visit_again: "visit_again",
      bot_call_again: "call_again",
      bot_go_visit: "go_visit",
      bot_go_call: "go_call",
      bot_reopen: "reopen",
      bot_price: "price",
      bot_emi: "emi",
      bot_refer: "refer",
      bot_call: "call",
      bot_office: "office",
      bot_lang: "change_lang",
      bot_close_yes: "close_ok",
      bot_close_no: "close_ok",
    };
    if (map[id]) return map[id];
  }
  const type = msg?.type;
  if (type === "audio") return "voice";
  if (type === "location") return "location";
  if (type === "image" || type === "document" || type === "video") return "media";
  if (type === "reaction") return "thanks";
  if (type === "sticker") return "thanks";
  if (type === "contacts") return "contact_card";
  // Polls, orders, view-once photos and any type WhatsApp adds later.
  if (type && !["text", "button", "interactive"].includes(type)) return "unsupported";

  const t = (text || "").trim();
  // Campaign template buttons ("Yes, I'm Interested", "Book …").
  if (type === "button" || type === "interactive") {
    if (RX.menuButton.test(t)) return "menu";
    if (RX.refer.test(t)) return "refer";
    if (!/interest/i.test(t) && RX.visit.test(t)) return "visit"; // "Book free site visit"
    if (!/interest/i.test(t) && RX.call.test(t)) return "call"; // "Talk to us"
    if (RX.interestedButton.test(t) && !RX.negative.test(t)) return "interested";
  }
  if (!t) return "unknown";
  if (RX.optout.test(t)) return "optout";
  if (RX.menu.test(t)) return "menu";
  if (RX.thanks.test(t)) return "thanks";
  if (RX.yesOnly.test(t)) return "interested";
  if (RX.support.test(t)) return "support";
  if (RX.refer.test(t)) return "refer";
  if (RX.warranty.test(t)) return "warranty";
  if (RX.netmeter.test(t)) return "netmeter";
  if (RX.battery.test(t)) return "battery";
  if (RX.emi.test(t)) return "emi";
  if (RX.price.test(t)) return "price";
  if (RX.visit.test(t)) return "visit";
  if (RX.service.test(t)) return "service";
  if (RX.office.test(t)) return "office";
  if (RX.call.test(t)) return "call";
  if (RX.bill.test(t)) return "price";
  if (RX.interestedText.test(t) && !RX.negative.test(t)) return "interested";
  // "Free hai?", "muft bijli" → the subsidy answer ("free site visit" was caught by visit above).
  if (RX.free.test(t)) return "price";
  if (RX.greeting.test(t) && t.split(/\s+/).length <= 5) return "greeting";
  return "unknown";
}

/** A typed "yes, book it" ("haan", "yes please", "ok book karo", "हाँ बुक करें") – not a no, not another question. */
export function saysYesBook(text: string, intent: Intent): boolean {
  const t = (text || "").trim();
  if (!t || RX.negative.test(t) || t.length > 60) return false;
  if (!["interested", "visit", "thanks", "unknown", "greeting", "call"].includes(intent)) return false;
  return /(yes|yeah|yep|sure|ok|okay|confirm|bilkul|haa*n|\bha\b|\bji\b|book|please|plz|kar\s*(do|de|dijiye|dein|o)|karo|karein|हाँ|हां|जी|बिल्कुल|बुक|कर\s*(दो|दें|दीजिए)|करो|करें)/i.test(t);
}

/** Language words typed instead of tapping the buttons. */
export function langFromWords(text: string): Lang | null {
  if (RX.langHi.test(text)) return "hi";
  if (RX.langEn.test(text)) return "en";
  if (RX.langHg.test(text)) return "hg";
  return null;
}

// ---------------------------------------------------------------------------------------------
// When the team will call (IST business hours: Mon–Sat 9 AM – 6 PM)
// ---------------------------------------------------------------------------------------------

export function callTime(lang: Lang, now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  const day = ist.getUTCDay(); // 0 = Sunday
  const hour = ist.getUTCHours();
  const pick = (en: string, hi: string, hg: string) => ({ en, hi, hg })[lang];
  if (day >= 1 && day <= 6 && hour >= 9 && hour < 18) return pick("shortly", "जल्द ही", "jaldi hi");
  if (day === 0 || (day === 6 && hour >= 18)) return pick("on Monday after 9 AM", "सोमवार सुबह 9 बजे के बाद", "Monday subah 9 baje ke baad");
  if (hour < 9) return pick("today after 9 AM", "आज सुबह 9 बजे के बाद", "aaj subah 9 baje ke baad");
  return pick("tomorrow after 9 AM", "कल सुबह 9 बजे के बाद", "kal subah 9 baje ke baad");
}

// ---------------------------------------------------------------------------------------------
// Words the customer sees
// ---------------------------------------------------------------------------------------------

export const LANG_PICKER =
  "Namaste! 🙏 Welcome to *Kailash Solar*.\nPlease choose your language 👇\n\n" +
  "नमस्ते! 🙏 *कैलाश सोलर* में आपका स्वागत है।\nकृपया अपनी भाषा चुनें 👇";

type Btn = { id: string; title: string };

/** The three languages of the bot (owner, 17 Dec 2026: Hinglish is a choice too). */
const LANG_BUTTONS: Btn[] = [
  { id: BOT_LANG_IDS.en, title: "English" },
  { id: BOT_LANG_IDS.hi, title: "हिंदी" },
  { id: BOT_LANG_IDS.hg, title: "Hinglish" },
];

const B: Record<Lang, Record<string, Btn>> = {
  en: {
    menu: { id: "bot_menu", title: "📋 All options" },
    visit: { id: "bot_visit", title: "Book free visit" },
    visitYes: { id: "bot_visit_yes", title: "✅ Yes, book visit" },
    visitAgain: { id: "bot_visit_again", title: "✅ Yes, book again" },
    callAgain: { id: "bot_call_again", title: "✅ Yes, call me" },
    price: { id: "bot_price", title: "Price & subsidy" },
    emi: { id: "bot_emi", title: "₹0 down / EMI" },
    call: { id: "bot_call", title: "Talk to our team" },
    refer: { id: "bot_refer", title: "🎁 Refer, get ₹3,000" },
  },
  hi: {
    menu: { id: "bot_menu", title: "📋 सभी विकल्प" },
    visit: { id: "bot_visit", title: "फ्री विज़िट बुक करें" },
    visitYes: { id: "bot_visit_yes", title: "✅ हाँ, बुक करें" },
    visitAgain: { id: "bot_visit_again", title: "✅ हाँ, फिर बुक करें" },
    callAgain: { id: "bot_call_again", title: "✅ हाँ, कॉल करें" },
    price: { id: "bot_price", title: "कीमत और सब्सिडी" },
    emi: { id: "bot_emi", title: "₹0 डाउन / EMI" },
    call: { id: "bot_call", title: "टीम से बात करें" },
    refer: { id: "bot_refer", title: "🎁 रेफर करें ₹3,000" },
  },
  hg: {
    menu: { id: "bot_menu", title: "📋 All options" },
    visit: { id: "bot_visit", title: "Free visit booking" },
    visitYes: { id: "bot_visit_yes", title: "✅ Haan, book karein" },
    visitAgain: { id: "bot_visit_again", title: "✅ Haan, book again" },
    callAgain: { id: "bot_call_again", title: "✅ Haan, call karein" },
    price: { id: "bot_price", title: "Price & subsidy" },
    emi: { id: "bot_emi", title: "₹0 down / EMI" },
    call: { id: "bot_call", title: "Team se baat karein" },
    refer: { id: "bot_refer", title: "🎁 Refer, get ₹3,000" },
  },
};

/** Messages that are not words. */
const CAPTION_INTENTS: Intent[] = ["price", "emi", "warranty", "netmeter", "service", "battery", "office", "visit", "call", "support"];
const NON_TEXT_INTENTS: Intent[] = ["media", "voice", "location", "contact_card", "unsupported"];

type HandoffKind = "file" | "voice" | "location" | "problem" | "question" | "other";
const HANDOFF: Record<Lang, { send: string; chat: string; footer: string; body: Record<HandoffKind, (when: string) => string>; prefill: Record<HandoffKind, string> }> = {
  en: {
    send: "Send on WhatsApp",
    chat: "Chat with our team",
    footer: "Type Menu to see all options",
    body: {
      file: (when) => `📄 Thank you! This is an automatic chat, so our team can't check files here.\n\nPlease send your *document, photo or video* to our main WhatsApp number *${PHONE}* for a quick answer. Our team will reply ${when}.\n\nTap the button below 👇`,
      voice: (when) => `🎤 Sorry, we can't listen to voice messages in this chat.\n\nPlease send your *voice message* to our main WhatsApp number *${PHONE}*. Our team will reply ${when}.\n\nTap the button below 👇`,
      location: (when) => `📍 Thank you for sharing your location!\n\nPlease also send your *location* to our main WhatsApp number *${PHONE}*, so our team can find your home easily. Our team will reply ${when}.\n\nTap the button below 👇`,
      problem: (when) => `📷 For a quick solution, send a *photo or video of the problem* to our main WhatsApp number *${PHONE}*. Our team will reply ${when} 👇`,
      question: (when) => `Sorry, I could not understand that. 🙏\n\nOur team can help you on our main WhatsApp number *${PHONE}*. They will reply ${when}.\n\nTap the button below 👇`,
      other: (when) => `Sorry, we can't open this message in this chat. 🙏\n\nPlease send it to our main WhatsApp number *${PHONE}*. Our team will reply ${when}.\n\nTap the button below 👇`,
    },
    prefill: {
      file: "Hi Kailash Solar, I want to send a document / photo.",
      voice: "Hi Kailash Solar, I want to send a voice message.",
      location: "Hi Kailash Solar, I am sending my location for the site visit.",
      problem: "Hi Kailash Solar, I have a problem with my solar system.",
      question: "Hi Kailash Solar, I have a question.",
      other: "Hi Kailash Solar, I want to talk to your team.",
    },
  },
  hi: {
    send: "WhatsApp पर भेजें",
    chat: "टीम से चैट करें",
    footer: "सभी विकल्प देखने के लिए Menu लिखें",
    body: {
      file: (when) => `📄 Thank you! यह ऑटोमैटिक चैट है, इसलिए हमारी टीम यहाँ फाइल नहीं देख सकती।\n\nजल्दी जवाब के लिए अपना *डॉक्यूमेंट, फोटो या वीडियो* हमारे मेन WhatsApp नंबर *${PHONE}* पर भेजें। हमारी टीम ${when} जवाब देगी।\n\nनीचे बटन दबाएं 👇`,
      voice: (when) => `🎤 Sorry, हम इस चैट में वॉइस मैसेज नहीं सुन सकते।\n\nअपना *वॉइस मैसेज* हमारे मेन WhatsApp नंबर *${PHONE}* पर भेजें। हमारी टीम ${when} जवाब देगी।\n\nनीचे बटन दबाएं 👇`,
      location: (when) => `📍 लोकेशन भेजने के लिए Thank you!\n\nअपनी *लोकेशन* हमारे मेन WhatsApp नंबर *${PHONE}* पर भी भेज दें, ताकि हमारी टीम आपके घर आसानी से पहुँच सके। हमारी टीम ${when} जवाब देगी।\n\nनीचे बटन दबाएं 👇`,
      problem: (when) => `📷 जल्दी समाधान के लिए *प्रॉब्लम की फोटो या वीडियो* हमारे मेन WhatsApp नंबर *${PHONE}* पर भेजें। हमारी टीम ${when} जवाब देगी 👇`,
      question: (when) => `Sorry, हम यह समझ नहीं पाए। 🙏\n\nहमारी टीम मेन WhatsApp नंबर *${PHONE}* पर आपकी मदद करेगी और ${when} जवाब देगी।\n\nनीचे बटन दबाएं 👇`,
      other: (when) => `Sorry, यह मैसेज इस चैट में नहीं खुल सकता। 🙏\n\nइसे हमारे मेन WhatsApp नंबर *${PHONE}* पर भेजें। हमारी टीम ${when} जवाब देगी।\n\nनीचे बटन दबाएं 👇`,
    },
    prefill: {
      file: "नमस्ते Kailash Solar, मुझे डॉक्यूमेंट / फोटो भेजनी है।",
      voice: "नमस्ते Kailash Solar, मुझे वॉइस मैसेज भेजना है।",
      location: "नमस्ते Kailash Solar, मैं साइट विज़िट के लिए अपनी लोकेशन भेज रहा/रही हूँ।",
      problem: "नमस्ते Kailash Solar, मेरे सोलर सिस्टम में प्रॉब्लम है।",
      question: "नमस्ते Kailash Solar, मेरा एक सवाल है।",
      other: "नमस्ते Kailash Solar, मुझे आपकी टीम से बात करनी है।",
    },
  },
  hg: {
    send: "WhatsApp par bhejein",
    chat: "Team se chat karein",
    footer: "Saare options ke liye Menu likhein",
    body: {
      file: (when) => `📄 Thank you! Yeh automatic chat hai, isliye hamari team yahan files check nahi kar sakti.\n\nQuick reply ke liye apna *document, photo ya video* hamare main WhatsApp number *${PHONE}* par bhejein. Hamari team ${when} reply karegi.\n\nNeeche button dabayein 👇`,
      voice: (when) => `🎤 Sorry, hum is chat mein voice message nahi sun sakte.\n\nApna *voice message* hamare main WhatsApp number *${PHONE}* par bhejein. Hamari team ${when} reply karegi.\n\nNeeche button dabayein 👇`,
      location: (when) => `📍 Location bhejne ke liye Thank you!\n\nApni *location* hamare main WhatsApp number *${PHONE}* par bhi bhej dein, taaki hamari team aapke ghar easily pahunch sake. Hamari team ${when} reply karegi.\n\nNeeche button dabayein 👇`,
      problem: (when) => `📷 Quick solution ke liye *problem ki photo ya video* hamare main WhatsApp number *${PHONE}* par bhejein. Hamari team ${when} reply karegi 👇`,
      question: (when) => `Sorry, hum yeh samajh nahi paaye. 🙏\n\nHamari team main WhatsApp number *${PHONE}* par aapki help karegi aur ${when} reply karegi.\n\nNeeche button dabayein 👇`,
      other: (when) => `Sorry, yeh message is chat mein nahi khul sakta. 🙏\n\nIse hamare main WhatsApp number *${PHONE}* par bhejein. Hamari team ${when} reply karegi.\n\nNeeche button dabayein 👇`,
    },
    prefill: {
      file: "Hi Kailash Solar, mujhe document / photo bhejni hai.",
      voice: "Hi Kailash Solar, mujhe voice message bhejna hai.",
      location: "Hi Kailash Solar, site visit ke liye meri location.",
      problem: "Hi Kailash Solar, mere solar system mein problem hai.",
      question: "Hi Kailash Solar, mera ek question hai.",
      other: "Hi Kailash Solar, mujhe aapki team se baat karni hai.",
    },
  },
};

export const MENU_ROWS: Record<Lang, { id: string; title: string; description: string }[]> = {
  en: [
    { id: "bot_visit", title: "Book free site visit", description: "Our engineer visits your home – free of cost" },
    { id: "bot_refer", title: "🎁 Refer & earn ₹3,000", description: "Refer a friend – get ₹3,000 when they install solar" },
    { id: "bot_price", title: "Price & subsidy", description: "Total subsidy ₹1,08,000 – only till March 2027" },
    { id: "bot_emi", title: "₹0 down payment / EMI", description: "Easy monthly EMI options" },
    { id: "bot_call", title: "Talk to our team", description: "Get a call back from us" },
    { id: "bot_office", title: "Office address & timing", description: "Shatabdi Nagar, Meerut" },
    { id: "bot_lang", title: "भाषा बदलें / Language", description: "हिंदी / Hinglish / English" },
  ],
  hi: [
    { id: "bot_visit", title: "फ्री साइट विज़िट", description: "हमारे इंजीनियर आपके घर आएंगे – बिल्कुल फ्री" },
    { id: "bot_refer", title: "🎁 रेफर करें ₹3,000 पाएं", description: "दोस्त solar लगवाए तो आपको ₹3,000 मिलेंगे" },
    { id: "bot_price", title: "कीमत और सब्सिडी", description: "कुल सब्सिडी ₹1,08,000 – सिर्फ़ मार्च 2027 तक" },
    { id: "bot_emi", title: "₹0 डाउन पेमेंट / EMI", description: "आसान मासिक EMI" },
    { id: "bot_call", title: "टीम से बात करें", description: "हम आपको call करेंगे" },
    { id: "bot_office", title: "ऑफिस का पता और समय", description: "शताब्दी नगर, मेरठ" },
    { id: "bot_lang", title: "Language / भाषा", description: "English / Hinglish / हिंदी" },
  ],
  hg: [
    { id: "bot_visit", title: "Free site visit", description: "Hamare engineer aapke ghar aayenge – bilkul free" },
    { id: "bot_refer", title: "🎁 Refer & earn ₹3,000", description: "Dost solar lagwaye toh aapko ₹3,000 milenge" },
    { id: "bot_price", title: "Price & subsidy", description: "Total subsidy ₹1,08,000 – sirf March 2027 tak" },
    { id: "bot_emi", title: "₹0 down payment / EMI", description: "Aasaan monthly EMI" },
    { id: "bot_call", title: "Team se baat karein", description: "Hum aapko call karenge" },
    { id: "bot_office", title: "Office ka pata & timing", description: "Shatabdi Nagar, Meerut" },
    { id: "bot_lang", title: "Language / भाषा", description: "Hinglish / हिंदी / English" },
  ],
};

const T = {
  en: {
    visitIsBooked: `✅ *Your site visit is already booked!*\n\nOur engineer will contact you soon.\n\n📍 To help our engineer reach you easily, please send your *location* to our WhatsApp number *${PHONE}* 👇`,
    sendLocation: "Send location",
    visitAgain: "Do you still want us to book a *site visit again*? Tap *✅ Yes, book again* to confirm 👇",
    callAgain: "Do you still want our team to *call you*? Tap *✅ Yes, call me* to confirm 👇",
    visitDone: "✅ Our team has already done your *site visit*.\n\nDo you want *another site visit*? Tap *✅ Yes, book again* to confirm 👇",
    contactCard: "👤 Thank you, we got the contact.\n\nDo you want to *refer* this person for solar? You get *₹3,000* when they install it. Tap below 👇",
    menuButton: "📋 Open menu",
    menuSection: "How can we help?",
    welcome:
      "Welcome to *Kailash Solar* – Meerut's No. 1 Solar Company. ☀️\n\n✅ Total government subsidy: *₹1,08,000* (only till *March 2027*)\n🎁 Refer a friend and get *₹3,000*\n\nHow can we help you? Tap a button below 👇",
    menuAgain: "What would you like to know? Tap *📋 Open menu* below 👇",
    visit:
      `🏠 *Book your FREE site visit*\n\nOur engineer visits your home, checks your roof and bill, and tells you the exact price – free of cost.\n\n` +
      `👉 Book in 30 seconds: ${SITE}/book-visit\n\nOr simply reply here with your *area / colony or PIN code* and our team will call you to fix a time.`,
    areaSaved: (when: string) =>
      `✅ Thank you! We have noted your area.\nOur team will call you ${when} to fix your *free site visit*.`,
    price:
      `☀️ *Solar price & subsidy*\n\n✅ Total government subsidy: *₹1,08,000* (3 kW and above, under *PM Surya Ghar*)\n⏳ Only *1 crore homes* will get it. Forms close when they are full, so book early!\n\n` +
      `The exact price depends on your electricity bill and roof. Our engineer tells you the exact price at a *free site visit*.`,
    emi:
      `💰 *₹0 down payment options*\n\nYou can get solar with *₹0 down payment* through easy bank EMI. ` +
      `In most homes the monthly EMI is less than the current electricity bill.\n\nOur team explains every EMI option at your free site visit.`,
    call: (when: string) =>
      `📞 Call us: *${PHONE}*\nTap to call: ${SITE}/call\n🕘 Mon–Sat, 9 AM – 6 PM\n\nWe have also asked our team to call you ${when}.`,
    warranty:
      `🛡️ *Warranty*\n\nOur Tier-1 solar panels (like Waaree / Adani) come with up to *30 years performance warranty*.\n` +
      `The exact warranty for panels, inverter and other parts is written in your quotation.\n\nOur engineer explains everything at your *free site visit*.`,
    netmeter:
      `⚡ *Net metering*\n\nYes! Kailash Solar does the complete net metering work with PVVNL for you.\nOnly the one-time meter fee is paid to PVVNL.\n\n` +
      `Extra units made by your solar go to the grid and reduce your bill.`,
    service: `🔧 *Service after installation*\n\nYes! We give *free AMC support* after installation.\nOur own team is in Meerut, so help is just one call away: 📞 ${PHONE}`,
    battery:
      `🔋 *Battery backup*\n\nYes, we also install solar with battery backup, so you get power even during power cuts.\n` +
      `Our engineer suggests the right option for your home at the *free site visit*.`,
    support: (when: string) => `🙏 Sorry for the trouble.\nPlease call our service team: 📞 ${PHONE}\nOr tap *Talk to our team* below and we will call you ${when}.`,
    callConfirm: `📞 Do you want our team to call you?\nTap *Talk to our team* below to confirm 👇\n\nOr call us now: *${PHONE}*`,
    visitConfirm:
      `🏠 *Would you like a FREE site visit?*\n\nOur engineer visits your home, checks your roof and bill, and tells you the exact price – free of cost.\n\n` +
      `To confirm, tap *✅ Yes, book visit* below 👇`,
    visitBooked: (when: string) =>
      `✅ Thank you! Your *free site visit* request is confirmed.\nOur team will call you ${when} to fix the time.\n\nYou can also reply with your *area / colony or PIN code* 👇`,
    alreadyVisit: (when: string) =>
      `Thank you for your patience! 🙏\n\n✅ Your *free site visit* request is already registered with us.\nOur team will call you ${when} to fix a time that suits you.\n\nWant to talk now? Call us: 📞 *${PHONE}*`,
    alreadyCall: (when: string) =>
      `Thank you for your patience! 🙏\n\n✅ Your *call request* is already registered with us.\nOur team will call you ${when}.\n\nWant to talk now? Call us: 📞 *${PHONE}*`,
    areaCheck: (area: string) => `Thank you! 🙏\nIs *${area}* your area for the *free site visit*?\nTap *✅ Yes, book visit* to confirm 👇`,
    locationCheck: `📍 Thank you for sharing your location!\nWould you like a *free site visit* here? Tap *✅ Yes, book visit* to confirm 👇`,
    office:
      `📍 *Kailash Solar*\n62, Sec 3, Industrial Area, Shatabdi Nagar, Meerut, Uttar Pradesh – 250103\n` +
      `🗺️ Map: ${MAPS}\n🕘 Mon–Sat, 9 AM – 6 PM (Sunday closed)\n📞 ${PHONE}`,
    noProblem: `No problem! 🙏\nWhenever you need us, just tap a button below or call us: 📞 ${PHONE}`,
    tapToBook: `🙏 Thank you!\nTo book your *FREE site visit and call*, please tap *✅ Yes, book visit* below 👇`,
    interested: (when: string) =>
      `Thank you for your interest! 🙏\n\n🏠 Shall we book a *FREE site visit and a call* for you?\nOur team will call you ${when} to fix a time, and our engineer will check your roof and bill – free of cost.\n\nTo confirm, tap *✅ Yes, book visit* below 👇`,
    thanks: "You're welcome! 🙏 Need anything else? Tap below 👇",
    closeOk: "🙏 Okay, your enquiry is closed.\nWhenever you want to know about solar, just tap the button below.",
    optout: "✅ Done. You will not get offers from us on WhatsApp any more.\nIf you need us later, just send *Hi*.",
  },
  hi: {
    visitIsBooked: `✅ *आपकी साइट विज़िट पहले से बुक है!*\n\nहमारे इंजीनियर जल्द ही आपसे संपर्क करेंगे।\n\n📍 इंजीनियर आसानी से पहुँच सकें, इसके लिए अपनी *लोकेशन* हमारे WhatsApp नंबर *${PHONE}* पर भेज दें 👇`,
    sendLocation: "लोकेशन भेजें",
    visitAgain: "क्या आप *साइट विज़िट फिर से* बुक करना चाहते हैं? कन्फर्म करने के लिए *✅ हाँ, फिर बुक करें* दबाएं 👇",
    callAgain: "क्या आप चाहते हैं कि हमारी टीम आपको *कॉल* करे? कन्फर्म करने के लिए *✅ हाँ, कॉल करें* दबाएं 👇",
    visitDone: "✅ हमारी टीम आपकी *साइट विज़िट* कर चुकी है।\n\nक्या आप *एक और साइट विज़िट* चाहते हैं? कन्फर्म करने के लिए *✅ हाँ, फिर बुक करें* दबाएं 👇",
    contactCard: "👤 Thank you, हमें कॉन्टैक्ट मिल गया है।\n\nक्या आप इन्हें सोलर के लिए *refer* करना चाहते हैं? इनके घर सोलर लगने पर आपको *₹3,000* मिलेंगे। नीचे दबाएं 👇",
    menuButton: "📋 मेन्यू खोलें",
    menuSection: "हम कैसे मदद करें?",
    welcome:
      "*कैलाश सोलर* में आपका स्वागत है – मेरठ की नंबर 1 सोलर कंपनी। ☀️\n\n✅ कुल सरकारी सब्सिडी: *₹1,08,000* (सिर्फ़ *मार्च 2027* तक)\n🎁 दोस्त को refer करें और *₹3,000* पाएं\n\nहम आपकी क्या मदद करें? नीचे बटन दबाएं 👇",
    menuAgain: "आप क्या जानना चाहते हैं? नीचे *📋 मेन्यू खोलें* दबाएं 👇",
    visit:
      `🏠 *फ्री साइट विज़िट बुक करें*\n\nहमारे इंजीनियर आपके घर आकर छत और बिजली का बिल देखेंगे और सही कीमत बताएंगे – बिल्कुल फ्री।\n\n` +
      `👉 30 सेकंड में बुक करें: ${SITE}/book-visit\n\nया यहीं अपना *एरिया / कॉलोनी या पिन कोड* लिख दें, हमारी टीम आपको call करके समय तय करेगी।`,
    areaSaved: (when: string) =>
      `✅ Thank you! आपका एरिया नोट कर लिया है।\nहमारी टीम आपको ${when} call करके *फ्री साइट विज़िट* का समय तय करेगी।`,
    price:
      `☀️ *सोलर की कीमत और सब्सिडी*\n\n✅ कुल सरकारी सब्सिडी: *₹1,08,000* (3 kW या ज़्यादा, *PM सूर्य घर* योजना में)\n⏳ यह सिर्फ़ *1 करोड़ घरों* को मिलेगी। फॉर्म पूरे होते ही बंद हो जाते हैं, इसलिए जल्दी बुक करें!\n\n` +
      `सही कीमत आपके बिजली के बिल और छत पर निर्भर करती है। हमारे इंजीनियर *फ्री साइट विज़िट* पर सही कीमत बताएंगे।`,
    emi:
      `💰 *₹0 डाउन पेमेंट*\n\nआप *₹0 डाउन पेमेंट* पर आसान बैंक EMI से सोलर लगवा सकते हैं। ` +
      `ज़्यादातर घरों में महीने की EMI अभी के बिजली के बिल से कम होती है।\n\nहमारी टीम फ्री साइट विज़िट पर EMI के सारे विकल्प समझाएगी।`,
    call: (when: string) =>
      `📞 हमें call करें: *${PHONE}*\nCall के लिए दबाएं: ${SITE}/call\n🕘 सोमवार–शनिवार, सुबह 9 – शाम 6\n\nहमने अपनी टीम को भी बता दिया है, वो आपको ${when} call करेगी।`,
    warranty:
      `🛡️ *वारंटी*\n\nहमारे Tier-1 सोलर पैनल (जैसे Waaree / Adani) पर *30 साल तक की परफॉर्मेंस वारंटी* मिलती है।\n` +
      `पैनल, इन्वर्टर और बाकी सामान की पूरी वारंटी आपके कोटेशन में लिखी होती है।\n\nहमारे इंजीनियर *फ्री साइट विज़िट* पर सब समझा देंगे।`,
    netmeter:
      `⚡ *नेट मीटरिंग*\n\nजी हाँ! नेट मीटरिंग का पूरा काम PVVNL के साथ कैलाश सोलर खुद करता है।\nसिर्फ़ मीटर की एक बार की फीस PVVNL को देनी होती है।\n\n` +
      `आपके सोलर से बनी ज़्यादा बिजली ग्रिड में जाती है और आपका बिल कम होता है।`,
    service: `🔧 *इंस्टॉलेशन के बाद सर्विस*\n\nजी हाँ! इंस्टॉलेशन के बाद हम *फ्री AMC सपोर्ट* देते हैं।\nहमारी अपनी टीम मेरठ में है, मदद बस एक call दूर है: 📞 ${PHONE}`,
    battery:
      `🔋 *बैटरी बैकअप*\n\nजी हाँ, हम बैटरी बैकअप वाला सोलर भी लगाते हैं, जिससे बिजली जाने पर भी लाइट रहती है।\n` +
      `आपके घर के लिए सही विकल्प हमारे इंजीनियर *फ्री साइट विज़िट* पर बताएंगे।`,
    support: (when: string) => `🙏 परेशानी के लिए माफ़ कीजिए।\nहमारी सर्विस टीम को call करें: 📞 ${PHONE}\nया नीचे *टीम से बात करें* दबाएं, हम आपको ${when} call करेंगे।`,
    callConfirm: `📞 क्या आप चाहते हैं कि हमारी टीम आपको call करे?\nकन्फर्म करने के लिए नीचे *टीम से बात करें* दबाएं 👇\n\nया अभी call करें: *${PHONE}*`,
    visitConfirm:
      `🏠 *क्या आप फ्री साइट विज़िट चाहते हैं?*\n\nहमारे इंजीनियर आपके घर आकर छत और बिजली का बिल देखेंगे और सही कीमत बताएंगे – बिल्कुल फ्री।\n\n` +
      `कन्फर्म करने के लिए नीचे *✅ हाँ, बुक करें* दबाएं 👇`,
    visitBooked: (when: string) =>
      `✅ Thank you! आपकी *फ्री साइट विज़िट* की रिक्वेस्ट कन्फर्म हो गई है।\nहमारी टीम आपको ${when} call करके समय तय करेगी।\n\nआप अपना *एरिया / कॉलोनी या पिन कोड* भी लिख सकते हैं 👇`,
    alreadyVisit: (when: string) =>
      `Thank you for your patience! 🙏\n\n✅ आपकी *फ्री साइट विज़िट* की रिक्वेस्ट हमारे पास पहले से रजिस्टर है।\nहमारी टीम आपको ${when} call करके आपकी सुविधा का समय तय करेगी।\n\nअभी बात करनी है? हमें call करें: 📞 *${PHONE}*`,
    alreadyCall: (when: string) =>
      `Thank you for your patience! 🙏\n\n✅ आपकी *call की रिक्वेस्ट* हमारे पास पहले से रजिस्टर है।\nहमारी टीम आपको ${when} call करेगी।\n\nअभी बात करनी है? हमें call करें: 📞 *${PHONE}*`,
    areaCheck: (area: string) => `Thank you! 🙏\nक्या *${area}* आपकी *फ्री साइट विज़िट* का एरिया है?\nकन्फर्म करने के लिए *✅ हाँ, बुक करें* दबाएं 👇`,
    locationCheck: `📍 लोकेशन भेजने के लिए Thank you!\nक्या आप यहाँ *फ्री साइट विज़िट* चाहते हैं? कन्फर्म करने के लिए *✅ हाँ, बुक करें* दबाएं 👇`,
    office:
      `📍 *कैलाश सोलर*\n62, सेक्टर 3, इंडस्ट्रियल एरिया, शताब्दी नगर, मेरठ, उत्तर प्रदेश – 250103\n` +
      `🗺️ नक्शा: ${MAPS}\n🕘 सोमवार–शनिवार, सुबह 9 – शाम 6 (रविवार बंद)\n📞 ${PHONE}`,
    noProblem: `कोई बात नहीं! 🙏\nजब भी ज़रूरत हो, नीचे बटन दबाएं या हमें call करें: 📞 ${PHONE}`,
    tapToBook: `🙏 Thank you!\n*फ्री साइट विज़िट और कॉल* बुक करने के लिए नीचे *✅ हाँ, बुक करें* दबाएं 👇`,
    interested: (when: string) =>
      `Thank you! 🙏\n\n🏠 क्या हम आपके लिए *फ्री साइट विज़िट और कॉल* बुक कर दें?\nहमारी टीम आपको ${when} कॉल करके समय तय करेगी, और इंजीनियर आपकी छत और बिल फ्री में चेक करेंगे।\n\nकन्फर्म करने के लिए नीचे *✅ हाँ, बुक करें* दबाएं 👇`,
    thanks: "आपका स्वागत है! 🙏 और कुछ जानना है? नीचे दबाएं 👇",
    closeOk: "🙏 ठीक है, आपकी enquiry बंद कर दी है।\nजब भी सोलर के बारे में जानना हो, नीचे बटन दबाएं।",
    optout: "✅ ठीक है। अब आपको WhatsApp पर हमारे ऑफ़र नहीं भेजे जाएंगे।\nबाद में ज़रूरत हो तो बस *Hi* भेज दें।",
  },
  hg: {
    visitIsBooked: `✅ *Aapki site visit pehle se book hai!*\n\nHamare engineer jaldi hi aapse contact karenge.\n\n📍 Engineer easily pahunch sakein, iske liye apni *location* hamare WhatsApp number *${PHONE}* par bhej dein 👇`,
    sendLocation: "Location bhejein",
    visitAgain: "Kya aap *site visit phir se* book karna chahte hain? Confirm karne ke liye *✅ Haan, book again* dabayein 👇",
    callAgain: "Kya aap chahte hain ki hamari team aapko *call* kare? Confirm karne ke liye *✅ Haan, call karein* dabayein 👇",
    visitDone: "✅ Hamari team aapki *site visit* kar chuki hai.\n\nKya aap *ek aur site visit* chahte hain? Confirm karne ke liye *✅ Haan, book again* dabayein 👇",
    contactCard: "👤 Thank you, humein contact mil gaya hai.\n\nKya aap inhe solar ke liye *refer* karna chahte hain? Inke ghar solar lagne par aapko *₹3,000* milenge. Neeche dabayein 👇",
    menuButton: "📋 Menu kholein",
    menuSection: "Hum kaise madad karein?",
    welcome:
      "*Kailash Solar* mein aapka swagat hai – Meerut's No. 1 Solar Company. ☀️\n\n✅ Total sarkari subsidy: *₹1,08,000* (sirf *March 2027* tak)\n🎁 Dost ko refer karein aur *₹3,000* paayein\n\nHum aapki kya madad karein? Neeche button dabayein 👇",
    menuAgain: "Ji bataiye, aap kya jaanna chahte hain? 😊\nNeeche *📋 Menu kholein* dabayein 👇",
    visit:
      `🏠 *FREE site visit book karein*\n\nHamare engineer aapke ghar aakar chhat aur bijli ka bill dekhenge, aur sahi price batayenge – bilkul free.\n\n` +
      `👉 30 second mein book karein: ${SITE}/book-visit\n\nYa yahin apna *area / colony ya PIN code* likh dein, hamari team call karke time fix kar legi.`,
    areaSaved: (when: string) =>
      `✅ Thank you! Aapka area note kar liya hai.\nHamari team aapko ${when} call karke *free site visit* ka time fix karegi.`,
    price:
      `☀️ *Solar ki price aur subsidy*\n\n✅ Total sarkari subsidy: *₹1,08,000* (3 kW ya zyada, *PM Surya Ghar* yojana mein)\n⏳ Yeh sirf *1 crore gharon* ko milegi. Form poore hote hi band ho jaate hain, isliye jaldi book karein!\n\n` +
      `Sahi price aapke bijli ke bill aur chhat par depend karti hai. Hamare engineer *free site visit* par exact price batayenge.`,
    emi:
      `💰 *₹0 down payment*\n\nAap *₹0 down payment* par aasaan bank EMI se solar lagwa sakte hain. ` +
      `Zyadatar gharon mein monthly EMI abhi ke bijli ke bill se kam hoti hai.\n\nHamari team free site visit par saare EMI options samjhayegi.`,
    call: (when: string) =>
      `📞 Humein call karein: *${PHONE}*\nCall ke liye dabayein: ${SITE}/call\n🕘 Mon–Sat, subah 9 – shaam 6\n\nHumne apni team ko bhi bata diya hai, woh aapko ${when} call karegi.`,
    warranty:
      `🛡️ *Warranty*\n\nHamare Tier-1 solar panels (jaise Waaree / Adani) par *30 saal tak ki performance warranty* milti hai.\n` +
      `Panel, inverter aur baaki saamaan ki poori warranty aapke quotation mein likhi hoti hai.\n\nHamare engineer *free site visit* par sab samjha denge.`,
    netmeter:
      `⚡ *Net metering*\n\nJi haan! Net metering ka poora kaam PVVNL ke saath Kailash Solar khud karta hai.\nSirf meter ki ek baar ki fees PVVNL ko deni hoti hai.\n\n` +
      `Aapke solar se bani extra bijli grid mein jaati hai aur aapka bill kam hota hai.`,
    service: `🔧 *Installation ke baad service*\n\nJi haan! Installation ke baad hum *free AMC support* dete hain.\nHamari apni team Meerut mein hai, madad bas ek call door hai: 📞 ${PHONE}`,
    battery:
      `🔋 *Battery backup*\n\nJi haan, hum battery backup wala solar bhi lagate hain, jisse bijli jaane par bhi light rehti hai.\n` +
      `Aapke ghar ke liye sahi option hamare engineer *free site visit* par batayenge.`,
    support: (when: string) => `🙏 Problem ke liye sorry.\nHamari service team ko call karein: 📞 ${PHONE}\nYa neeche *Team se baat karein* dabayein, hum aapko ${when} call karenge.`,
    callConfirm: `📞 Kya aap chahte hain ki hamari team aapko call kare?\nConfirm karne ke liye neeche *Team se baat karein* dabayein 👇\n\nYa abhi call karein: *${PHONE}*`,
    visitConfirm:
      `🏠 *Kya aap FREE site visit chahte hain?*\n\nHamare engineer aapke ghar aakar chhat aur bijli ka bill dekhenge, aur sahi price batayenge – bilkul free.\n\n` +
      `Confirm karne ke liye neeche *✅ Haan, book karein* dabayein 👇`,
    visitBooked: (when: string) =>
      `✅ Thank you! Aapki *free site visit* ki request confirm ho gayi hai.\nHamari team aapko ${when} call karke time fix karegi.\n\nAap apna *area / colony ya PIN code* bhi bhej sakte hain 👇`,
    alreadyVisit: (when: string) =>
      `Thank you for your patience! 🙏\n\n✅ Aapki *free site visit* ki request hamare paas pehle se registered hai.\nHamari team aapko ${when} call karke aapke hisaab se time fix karegi.\n\nAbhi baat karni hai? Humein call karein: 📞 *${PHONE}*`,
    alreadyCall: (when: string) =>
      `Thank you for your patience! 🙏\n\n✅ Aapki *call ki request* hamare paas pehle se registered hai.\nHamari team aapko ${when} call karegi.\n\nAbhi baat karni hai? Humein call karein: 📞 *${PHONE}*`,
    areaCheck: (area: string) => `Thank you! 🙏\nKya *${area}* aapki *free site visit* ka area hai?\nConfirm karne ke liye *✅ Haan, book karein* dabayein 👇`,
    locationCheck: `📍 Location bhejne ke liye Thank you!\nKya aap yahan *free site visit* chahte hain? Confirm karne ke liye *✅ Haan, book karein* dabayein 👇`,
    office:
      `📍 *Kailash Solar*\n62, Sec 3, Industrial Area, Shatabdi Nagar, Meerut, Uttar Pradesh – 250103\n` +
      `🗺️ Map: ${MAPS}\n🕘 Mon–Sat, subah 9 – shaam 6 (Sunday band)\n📞 ${PHONE}`,
    noProblem: `No problem! 🙏\nJab bhi zaroorat ho, neeche button dabayein ya humein call karein: 📞 ${PHONE}`,
    tapToBook: `🙏 Thank you!\n*FREE site visit aur call* book karne ke liye neeche *✅ Haan, book karein* button dabayein 👇`,
    interested: (when: string) =>
      `Thank you! 🙏\n\n🏠 Kya hum aapke liye *FREE site visit aur call* book kar dein?\nHumari team aapko ${when} call karke time fix karegi, aur engineer aapki chhat aur bill free mein check karenge.\n\nConfirm karne ke liye neeche *✅ Haan, book karein* dabayein 👇`,
    thanks: "Welcome! 🙏 Aur kuch jaanna hai? Neeche dabayein 👇",
    closeOk: "🙏 Theek hai, aapki enquiry band kar di hai.\nJab bhi solar ke baare mein jaanna ho, neeche button dabayein.",
    optout: "✅ Theek hai. Ab aapko WhatsApp par hamare offers nahi bheje jayenge.\nBaad mein zaroorat ho toh bas *Hi* bhej dein.",
  },
};

// ---------------------------------------------------------------------------------------------
// State (Zoho notes, with an in-memory fallback)
// ---------------------------------------------------------------------------------------------

export type BotState = {
  lang: Lang | null;
  askLang: { at: number; pending: Intent } | null;
  askArea: { at: number } | null;
};

const memory = new Map<string, { lang?: Lang; askLang?: { at: number; pending: Intent }; askArea?: { at: number } }>();

/** Reads language and open questions from the lead's note titles (newest wins). */
export function stateFromNotes(titles: string[], now = Date.now()): BotState {
  type Ev = { kind: string; at: number; tail: string[]; i: number };
  const evs: Ev[] = [];
  for (const title of titles) {
    const bot = title.match(/^Bot – (lang|ask lang|ask area) @(\S+)(?: \| (.*))?$/);
    if (bot) {
      const at = Date.parse(bot[2]);
      if (Number.isFinite(at)) evs.push({ kind: bot[1], at, tail: (bot[3] || "").split(" | "), i: evs.length });
      continue;
    }
    // The referral chat's language choice counts too (its "ask lang" step has no real choice yet).
    const ref = title.match(/^Referral – (ask name|ask phone|done) @(\S+) \| (en|hi|hg)\b/);
    if (ref) {
      const at = Date.parse(ref[2]);
      if (Number.isFinite(at)) evs.push({ kind: "lang", at, tail: [ref[3]], i: evs.length });
    }
  }
  // Newest first; notes saved in the same millisecond keep Zoho's order (oldest-first list → later wins).
  evs.sort((a, b) => b.at - a.at || b.i - a.i);
  const langEv = evs.find((e) => e.kind === "lang");
  const lang: Lang | null = langEv ? (langEv.tail[0] === "hi" || langEv.tail[0] === "hg" ? langEv.tail[0] : "en") : null;
  const latest = evs[0];
  const askLang =
    latest && latest.kind === "ask lang" && now - latest.at < ASK_LANG_TTL_HOURS * 3600_000
      ? { at: latest.at, pending: (latest.tail[0] as Intent) || "greeting" }
      : null;
  const areaEv = evs.find((e) => e.kind === "ask area");
  // Open only while it is the newest step (a later language/area note closes it).
  const askArea = areaEv && latest === areaEv && now - areaEv.at < AREA_TTL_HOURS * 3600_000 ? { at: areaEv.at } : null;
  return { lang, askLang, askArea };
}

function title(kind: string, ...tail: string[]) {
  return `${PREFIX}${kind} @${new Date().toISOString()}${tail.length ? " | " + tail.join(" | ") : ""}`.slice(0, 120);
}

async function remember(phone: string, leadId: string | null, kind: "lang" | "ask lang" | "ask area", value: string) {
  const m = memory.get(phone) || {};
  if (kind === "lang") {
    m.lang = value as Lang;
    delete m.askLang;
    delete m.askArea;
  }
  if (kind === "ask lang") m.askLang = { at: Date.now(), pending: value as Intent };
  if (kind === "ask area") m.askArea = { at: Date.now() };
  memory.set(phone, m);
  if (leadId) {
    await addNoteToZohoLead(leadId, title(kind, value), `WhatsApp bot (${istNowString()}): ${kind} = ${value}`).catch(() => false);
  }
}

/** Saves the language while the answer is already going out, so the customer doesn't wait for the CRM. */
async function rememberWhile<R>(phone: string, leadId: string | null, lang: Lang, reply: () => Promise<R>): Promise<R> {
  const saved = remember(phone, leadId, "lang", lang); // stamped first, so a later "ask area" step stays the newest
  const result = await reply();
  await saved;
  return result;
}

function memoryState(phone: string): BotState {
  const m = memory.get(phone) || {};
  const now = Date.now();
  return {
    lang: m.lang || null,
    askLang: m.askLang && now - m.askLang.at < ASK_LANG_TTL_HOURS * 3600_000 ? m.askLang : null,
    askArea: m.askArea && now - m.askArea.at < AREA_TTL_HOURS * 3600_000 ? m.askArea : null,
  };
}

/** Prefer Zoho's view of the state; fill gaps from memory (e.g. Zoho write still in flight). */
export function mergeState(phone: string, fromNotes: BotState | null): BotState {
  const mem = memoryState(phone);
  if (!fromNotes) return mem;
  return {
    lang: fromNotes.lang || mem.lang,
    askLang: fromNotes.askLang || (fromNotes.lang ? null : mem.askLang),
    askArea: fromNotes.askArea || mem.askArea,
  };
}

// Not understood → the menu is shown every time, so the chat never dead-ends. The only limit: after this many
// menus in a row within the window we stop, so two auto-reply bots can't answer each other forever.
const FALLBACK_MAX = 5;
const FALLBACK_WINDOW_MIN = 10;
const fallbacks = new Map<string, number[]>();

// ---------------------------------------------------------------------------------------------
// The bot
// ---------------------------------------------------------------------------------------------

export type BotResult = {
  intent: Intent;
  lang: Lang | null;
  /** True when the team should get a WhatsApp alert for this message (a real request, not menu browsing). */
  alertTeam: boolean;
  /** Short label for the team alert / Zoho note. */
  summary: string;
  /** The customer tapped Refer: the caller starts the referral chat (in `lang` if known). */
  startReferral?: boolean;
};

export type BotInput = {
  phone: string;
  leadId: string | null;
  msg: any;
  text: string;
  /** Lead note titles, if the caller already fetched them (null when there is no lead / no Zoho). */
  noteTitles: string[] | null;
  isNewLead: boolean;
  /** The lead's status in Zoho ("Site Visit Done" …). */
  leadStatus?: string | null;
};

/** Welcome: the two most common actions as big buttons, plus "All options" for the full menu. */
async function sendWelcome(phone: string, lang: Lang) {
  return sendWhatsappButtons(phone, T[lang].welcome, [B[lang].visit, B[lang].refer, B[lang].menu]);
}

async function sendMenu(phone: string, lang: Lang, body: string) {
  return sendWhatsappList(phone, body, T[lang].menuButton, MENU_ROWS[lang], T[lang].menuSection);
}

/** Phones whose request already reached the team, and what it was (set by runBot for this message). */
const alreadyAsked = new Map<string, Registered>();
/** Phones whose site visit is already done, by their Zoho status (set by runBot for this message). */
const visitDone = new Set<string>();
/** Phones whose site visit is booked: the team tapped "Visit booked" on /zohoupdate. */
const visitBookedByTeam = new Set<string>();
/** `recent`: asked less than a day ago, so it is not asked (or emailed) again yet. */
type Registered = { kind: "visit" | "call"; recent: boolean };
const VISIT_DONE_STATUSES: string[] = [LEAD_STATUS.VISIT_DONE, LEAD_STATUS.QUOTATION_SENT, LEAD_STATUS.WON];
/** Phones we have asked for their area / PIN (set by runBot for this message). */
const askingArea = new Set<string>();

async function alreadyRegistered(phone: string, t: any, b: Record<string, Btn>, when: string, base: { intent: Intent; lang: Lang }): Promise<BotResult> {
  const { kind, recent } = alreadyAsked.get(phone) || { kind: "call", recent: true };
  const body = kind === "visit" ? t.alreadyVisit(when) : t.alreadyCall(when);
  if (recent) {
    await sendWhatsappButtons(phone, body, [b.refer, b.price, b.menu]);
    return { ...base, alertTeam: false, summary: `asked again (${base.intent}) – ${kind} already registered` };
  }
  // Owner's rule (17 Dec 2026): they may want it again (the visit may already be done). Only the tap is emailed.
  const wantsCall = base.intent === "call" || base.intent === "call_again";
  await sendWhatsappButtons(phone, `${body}\n\n${wantsCall ? t.callAgain : t.visitAgain}`, [wantsCall ? b.callAgain : b.visitAgain, b.price, b.menu]);
  return { ...base, alertTeam: false, summary: `asked again (${base.intent}) – ${kind} already registered, asked to confirm again` };
}

/** The team booked the visit: say so and ask for the location on the main number. No second booking, no email. */
async function visitIsBooked(phone: string, t: any, base: { intent: Intent; lang: Lang }): Promise<BotResult> {
  const h = HANDOFF[base.lang];
  await sendWhatsappLink(phone, t.visitIsBooked, t.sendLocation, `https://wa.me/${MAIN_WHATSAPP}?text=${encodeURIComponent(h.prefill.location)}`, h.footer);
  return { ...base, alertTeam: false, summary: "visit already booked by the team – asked for the location on the main number" };
}

/** Zoho says the visit is done: ask before booking another one. */
async function askAnotherVisit(phone: string, t: any, b: Record<string, Btn>, base: { intent: Intent; lang: Lang }): Promise<BotResult> {
  await sendWhatsappButtons(phone, t.visitDone, [b.visitAgain, b.call, b.menu]);
  return { ...base, alertTeam: false, summary: "visit already done – asked if they want another one" };
}

// Several photos sent together get one answer, not one each.
const HANDOFF_QUIET_MS = 2 * 60_000;
const handoffs = new Map<string, number>();

/**
 * Anything the bot can't handle itself (files, voice, location, an unclear question …): one button that opens our
 * main WhatsApp number with a short message already typed. Saved in Zoho; the team is not emailed.
 */
async function toMainNumber(
  phone: string,
  leadId: string | null,
  kind: HandoffKind,
  base: { intent: Intent; lang: Lang },
  when: string,
  summary: string,
  typed = ""
): Promise<BotResult> {
  const result: BotResult = { ...base, alertTeam: false, summary: `${summary} – sent to the main number` };
  const key = `${phone}:${kind}`;
  const last = handoffs.get(key) || 0;
  if (kind === "file" && Date.now() - last < HANDOFF_QUIET_MS) return { ...result, summary: `${summary} – main number already given` };
  if (handoffs.size > 5000) handoffs.clear();
  handoffs.set(key, Date.now());
  const h = HANDOFF[base.lang];
  const prefill = kind === "question" && typed ? typed.slice(0, 300) : h.prefill[kind];
  await Promise.all([
    sendWhatsappLink(phone, h.body[kind](when), kind === "question" || kind === "other" ? h.chat : h.send, `https://wa.me/${MAIN_WHATSAPP}?text=${encodeURIComponent(prefill)}`, h.footer),
    leadId ? addNoteToZohoLead(leadId, title("main number", kind), `Bot (${istNowString()}): asked them to continue on ${PHONE} (${kind}).`).catch(() => false) : null,
  ]);
  return result;
}

/** What the team was last emailed about for this lead within the window, or null. */
function registeredRequest(titles: string[] | null): Registered | null {
  if (!emailedWithin(titles)) return null;
  const last = (titles || [])
    .map((t) => t.match(/^Team email @(\S+) \| (.*)$/))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]))[0];
  return { kind: last && /visit|area|location/.test(last[2]) ? "visit" : "call", recent: emailedWithin(titles, Date.now(), CONFIRM_AGAIN_H) };
}

async function askOrCall(phone: string, t: any, b: Record<string, Btn>, when: string, msg: any, base: { intent: Intent; lang: Lang }): Promise<BotResult> {
  if (!tapped(msg)) {
    await sendWhatsappButtons(phone, t.callConfirm, [b.call, b.visit, b.menu]);
    return { ...base, alertTeam: false, summary: "typed about a call – asked to confirm" };
  }
  await sendWhatsappButtons(phone, t.call(when), [b.visit, b.price, b.menu]);
  return { ...base, alertTeam: true, summary: "asked for a CALL BACK" };
}

/** A button or menu row the customer tapped (ours or a campaign template's), not words they typed. */
const tapped = (msg: any) => msg?.type === "interactive" || msg?.type === "button";

async function answer(phone: string, lang: Lang, intent: Intent, leadId: string | null, text: string, msg: any): Promise<BotResult> {
  const t = T[lang];
  const b = B[lang];
  const when = callTime(lang);
  const base = { intent, lang };
  switch (intent) {
    case "greeting":
      await sendWelcome(phone, lang);
      return { ...base, alertTeam: false, summary: "said hi – welcome buttons sent" };
    case "menu":
      await sendMenu(phone, lang, t.menuAgain);
      return { ...base, alertTeam: false, summary: "opened the menu" };
    case "visit":
    case "call":
      if (intent === "visit" && visitBookedByTeam.has(phone)) return visitIsBooked(phone, t, base);
      // Already booked / asked (website form or an earlier tap): say what is registered; no second booking or email.
      if (alreadyAsked.has(phone)) return alreadyRegistered(phone, t, b, when, base);
      if (intent === "call") return askOrCall(phone, t, b, when, msg, base);
      if (visitDone.has(phone)) return askAnotherVisit(phone, t, b, base);
      // Owner's rule (15 Dec 2026): a visit is confirmed only by their area / PIN (or location) or the
      // "Yes, book visit" tap. Until then the team is not emailed – not even after "Book free visit".
      await sendWhatsappButtons(phone, t.visitConfirm, [b.visitYes, b.price, b.menu]);
      await remember(phone, leadId, "ask area", lang);
      return { ...base, alertTeam: false, summary: "asked about a visit – asked for area / confirmation" };
    // "Yes" under a visit-done / not-interested message: always a fresh request, whatever was asked before.
    case "go_call":
      await sendWhatsappButtons(phone, t.call(when), [b.emi, b.price, b.menu]);
      return { ...base, alertTeam: true, summary: "visit is done – wants a call about going ahead" };
    case "reopen":
      // "Open my enquiry again": one confirming tap books the visit, as everywhere.
      await sendWhatsappButtons(phone, t.interested(when), [{ id: "bot_go_visit", title: b.visitYes.title }, b.emi, b.price]);
      return { ...base, alertTeam: false, summary: "opened the enquiry again – asked to confirm a visit" };
    case "go_visit":
      await sendWhatsappButtons(phone, t.visitBooked(when), [b.price, b.emi, b.menu]);
      // Back to "New", so the team sees them under "To update".
      if (leadId) await updateZohoLead(leadId, { Lead_Status: LEAD_STATUS.NEW }).catch(() => false);
      await remember(phone, leadId, "ask area", lang);
      return { ...base, alertTeam: true, summary: "was not interested before – CONFIRMED a FREE site visit" };
    case "visit_again":
    case "call_again":
      if (intent === "visit_again" && visitBookedByTeam.has(phone)) return visitIsBooked(phone, t, base);
      // "Yes, book again": a second confirmation is emailed, but not within a day of the last request.
      if (alreadyAsked.get(phone)?.recent) return alreadyRegistered(phone, t, b, when, base);
      if (intent === "call_again") {
        await sendWhatsappButtons(phone, t.call(when), [b.visit, b.price, b.menu]);
        return { ...base, alertTeam: true, summary: "asked for a call before and CONFIRMED AGAIN" };
      }
      await sendWhatsappButtons(phone, t.visitBooked(when), [b.price, b.emi, b.menu]);
      return { ...base, alertTeam: true, summary: "asked for a visit before and CONFIRMED AGAIN" };
    case "visit_yes":
      if (visitBookedByTeam.has(phone)) return visitIsBooked(phone, t, base);
      if (alreadyAsked.has(phone)) return alreadyRegistered(phone, t, b, when, base);
      if (visitDone.has(phone)) return askAnotherVisit(phone, t, b, base);
      await sendWhatsappButtons(phone, t.visitBooked(when), [b.price, b.emi, b.menu]);
      await remember(phone, leadId, "ask area", lang);
      return { ...base, alertTeam: true, summary: "CONFIRMED a FREE site visit" };
    case "area": {
      const pin = text.match(RX.pin)?.[0];
      const saveArea = leadId
        ? addNoteToZohoLead(leadId, `WhatsApp: visit area "${text.slice(0, 40)}"`, `Area / PIN for site visit (${istNowString()}): ${text}`).catch(() => false)
        : null;
      // Already confirmed (e.g. tapped "Yes, book visit"): just save the area – no second email.
      if (alreadyAsked.has(phone)) {
        await Promise.all([sendWhatsappButtons(phone, t.areaSaved(when), [b.price, b.emi, b.menu]), remember(phone, leadId, "lang", lang), saveArea]);
        return { ...base, alertTeam: false, summary: `area for the booked visit: ${text.slice(0, 80)}` };
      }
      // Owner's rule (15 Dec 2026): an area / PIN is saved, but only the "Yes, book visit" tap confirms the visit.
      await Promise.all([
        sendWhatsappButtons(phone, t.areaCheck(text.trim().slice(0, 40)), [b.visitYes, b.call, b.menu]),
        leadId && pin ? updateZohoLead(leadId, { Zip_Code: pin }).catch(() => false) : null,
        saveArea,
      ]);
      return { ...base, alertTeam: false, summary: `area "${text.slice(0, 40)}" – asked to tap to confirm` };
    }
    case "price":
      await sendWhatsappButtons(phone, t.price, [b.visit, b.emi, b.menu]);
      return { ...base, alertTeam: false, summary: "asked about price & subsidy" };
    case "emi":
      await sendWhatsappButtons(phone, t.emi, [b.visit, b.price, b.menu]);
      return { ...base, alertTeam: false, summary: "asked about ₹0 down payment / EMI" };
    case "office":
      await sendWhatsappButtons(phone, t.office, [b.visit, b.call, b.menu]);
      return { ...base, alertTeam: false, summary: "asked for the office address" };
    case "interested":
      if (visitBookedByTeam.has(phone)) return visitIsBooked(phone, t, base);
      if (alreadyAsked.has(phone)) return alreadyRegistered(phone, t, b, when, base);
      if (visitDone.has(phone)) return askAnotherVisit(phone, t, b, base);
      // Owner's rule (15 Dec 2026): "Yes, I'm Interested" only asks to confirm a free visit + call. The team is
      // emailed when they confirm (tap "Yes, book visit", type "haan book karo", or send their area / PIN).
      await sendWhatsappButtons(phone, t.interested(when), [b.visitYes, b.call, b.menu]);
      await remember(phone, leadId, "ask area", lang);
      return { ...base, alertTeam: false, summary: msg?.type === "text" ? "is INTERESTED (typed it) – asked to confirm a visit" : "tapped INTERESTED – asked to confirm a visit" };
    case "thanks":
      if (msg?.type === "reaction") return { ...base, alertTeam: false, summary: "reacted" };
      await sendWhatsappButtons(phone, t.thanks, [b.visit, b.refer, b.menu]);
      return { ...base, alertTeam: false, summary: "said thanks / ok" };
    case "voice":
      return toMainNumber(phone, leadId, "voice", base, when, "sent a VOICE note");
    case "media":
    {
      const handed = await toMainNumber(phone, leadId, "file", base, when, `sent a ${["image", "document", "video"].includes(msg?.type) ? msg.type : "file"}`);
      // A photo with a question under it ("price?") gets that answer too.
      const asked = /^\[/.test(text) ? "unknown" : detectIntent({ type: "text" }, text);
      if (CAPTION_INTENTS.includes(asked)) await answer(phone, lang, asked, leadId, text, { type: "text" });
      return handed;
    }
    case "unsupported":
      return toMainNumber(phone, leadId, "other", base, when, `sent something the bot can't read (${msg?.type || "?"})`);
    case "contact_card":
      // Usually a friend's number: offer the referral, which asks for the friend's details step by step.
      await sendWhatsappButtons(phone, t.contactCard, [b.refer, b.call, b.menu]);
      return { ...base, alertTeam: false, summary: "shared a contact – asked if they want to refer" };
    case "location": {
      const loc = msg?.location;
      const where = loc ? `${loc.name || loc.address || ""} https://maps.google.com/?q=${loc.latitude},${loc.longitude}`.trim() : "";
      // Owner's rule (17 Dec 2026): the team takes locations on the main number. It is saved in Zoho here as well.
      const [handed] = await Promise.all([
        toMainNumber(phone, leadId, "location", base, when, `shared LOCATION ${where}`.trim()),
        leadId && where
          ? addNoteToZohoLead(leadId, "WhatsApp: shared location", `Location (${istNowString()}): ${where}`).catch(() => false)
          : null,
      ]);
      // A location never books by itself: without a booking yet, one tap confirms the visit.
      if (!alreadyAsked.has(phone) && !visitDone.has(phone)) {
        await sendWhatsappButtons(phone, t.locationCheck, [b.visitYes, b.call, b.menu]);
        await remember(phone, leadId, "ask area", lang);
      }
      return handed;
    }
    case "warranty":
      await sendWhatsappButtons(phone, t.warranty, [b.visit, b.price, b.menu]);
      return { ...base, alertTeam: false, summary: "asked about warranty" };
    case "netmeter":
      await sendWhatsappButtons(phone, t.netmeter, [b.visit, b.price, b.menu]);
      return { ...base, alertTeam: false, summary: "asked about net metering" };
    case "service":
      await sendWhatsappButtons(phone, t.service, [b.visit, b.call, b.menu]);
      return { ...base, alertTeam: false, summary: "asked about service / AMC" };
    case "battery":
      await sendWhatsappButtons(phone, t.battery, [b.visit, b.price, b.menu]);
      return { ...base, alertTeam: false, summary: "asked about battery backup" };
    case "support":
      await sendWhatsappButtons(phone, t.support(when), [b.call, b.menu]);
      await toMainNumber(phone, leadId, "problem", base, when, "");
      return { ...base, alertTeam: false, summary: `has a PROBLEM with their solar: ${text.slice(0, 80)}` };
    case "close_ok":
      // Owner (18 Dec 2026): both buttons keep it closed. The tap opens the free 24 hours, so the "Not interested"
      // follow-ups (src/lib/engage.ts) still go out after it.
      await sendWhatsappButtons(phone, t.closeOk, [b.menu]);
      return { ...base, alertTeam: false, summary: `confirmed the enquiry is closed ("${text.slice(0, 30)}")` };
    case "optout":
      await sendWhatsappText(phone, t.optout);
      return { ...base, alertTeam: false, summary: "opted out" };
    case "change_lang":
      await sendWhatsappButtons(phone, LANG_PICKER, LANG_BUTTONS);
      await remember(phone, leadId, "ask lang", "greeting");
      return { ...base, alertTeam: false, summary: "changing language" };
    case "refer":
      return { ...base, alertTeam: false, summary: "tapped Refer", startReferral: true };
    case "unknown":
    default: {
      const now = Date.now();
      const recent = (fallbacks.get(phone) || []).filter((at) => now - at < FALLBACK_WINDOW_MIN * 60_000);
      if (recent.length >= FALLBACK_MAX) {
        return { ...base, intent: "unknown", alertTeam: false, summary: "many unclear messages in a row (bot paused, maybe another auto-reply)" };
      }
      fallbacks.set(phone, [...recent, now]);
      await toMainNumber(phone, leadId, "question", base, when, "", text);
      await sendMenu(phone, lang, t.menuAgain);
      return { ...base, intent: "unknown", alertTeam: false, summary: "asked a QUESTION the bot can't answer – sent to the main number" };
    }
  }
}

/**
 * Replies to one incoming customer message. The caller has already found or created the Zoho lead.
 * Opt-out tagging, team alerts and the referral chat stay in the webhook; this only decides and sends the reply.
 */
export async function runBot(input: BotInput): Promise<BotResult> {
  const { phone, leadId, msg, text } = input;
  const state = mergeState(phone, input.noteTitles ? stateFromNotes(input.noteTitles) : null);
  const registered = registeredRequest(input.noteTitles);
  if (registered) alreadyAsked.set(phone, registered);
  // The team marked "Visit booked" on /zohoupdate: the visit is registered, however long ago they asked.
  else if ((input.leadStatus || "").trim() === LEAD_STATUS.VISIT_SCHEDULED) alreadyAsked.set(phone, { kind: "visit", recent: false });
  else alreadyAsked.delete(phone);
  if (VISIT_DONE_STATUSES.includes((input.leadStatus || "").trim())) visitDone.add(phone);
  else visitDone.delete(phone);
  if ((input.leadStatus || "").trim() === LEAD_STATUS.VISIT_SCHEDULED) visitBookedByTeam.add(phone);
  else visitBookedByTeam.delete(phone);
  if (state.askArea) askingArea.add(phone);
  else askingArea.delete(phone);
  const buttonId: string | undefined = msg?.interactive?.button_reply?.id;

  // 1) Language buttons (or the words "Hindi" / "English").
  let picked: Lang | null = null;
  const byButton = (Object.keys(BOT_LANG_IDS) as Lang[]).find((l) => BOT_LANG_IDS[l] === buttonId);
  if (byButton) picked = byButton;
  else if (msg?.type === "text") picked = langFromWords(text);
  if (picked) {
    const lang = picked;
    const pending = state.askLang?.pending;
    // Answer what they asked before the language question; otherwise show the menu.
    const next: Intent = pending && pending !== "unknown" && pending !== "change_lang" && pending !== "optout" ? pending : "greeting";
    if (next === "greeting") {
      await rememberWhile(phone, leadId, lang, () => sendWelcome(phone, lang));
      return { intent: "greeting", lang: picked, alertTeam: false, summary: `chose ${{ en: "English", hi: "Hindi", hg: "Hinglish" }[picked]}` };
    }
    // The language tap is not a "yes" to a call or visit they typed earlier: those still ask to confirm.
    const asked = next === "call" || next === "visit" ? { type: "text" } : msg;
    return rememberWhile(phone, leadId, lang, () => answer(phone, lang, next, leadId, text, asked));
  }

  let intent = detectIntent(msg, text);

  // We asked "Shall we book a free visit?" and they typed "ok", "thanks", "haan book karo" … instead of tapping.
  // Owner's rule (15 Dec 2026): only a button tap confirms. Ask again, with the button.
  if (state.askArea && !alreadyAsked.has(phone) && msg?.type === "text" && RX.negative.test(text) && ["unknown", "interested", "visit", "thanks"].includes(intent)) {
    const lang: Lang = state.lang || (hasDevanagari(text) ? "hi" : "hg");
    const b = B[lang];
    await remember(phone, leadId, "lang", lang); // closes the visit question
    await sendWhatsappButtons(phone, T[lang].noProblem, [b.price, b.refer, b.menu]);
    return { intent, lang, alertTeam: false, summary: `said no to the visit ("${text.slice(0, 30)}")` };
  }
  if (state.askArea && !alreadyAsked.has(phone) && msg?.type === "text" && saysYesBook(text, intent)) {
    const lang: Lang = state.lang || (hasDevanagari(text) ? "hi" : "hg");
    const b = B[lang];
    await sendWhatsappButtons(phone, T[lang].tapToBook, [b.visitYes, b.call, b.menu]);
    return { intent, lang, alertTeam: false, summary: `typed "${text.slice(0, 30)}" – asked to tap to confirm the visit` };
  }

  // 2) Opt-out always works, in any language state.
  if (intent === "optout") return answer(phone, state.lang || (hasDevanagari(text) ? "hi" : isHinglish(text) ? "hg" : "en"), "optout", leadId, text, msg);

  // Files, voice notes, locations … are answered straight away, even before a language is chosen: the language
  // question alone lost people who sent their bill first (17 Dec 2026).
  if (NON_TEXT_INTENTS.includes(intent) && !state.lang) {
    return rememberWhile(phone, leadId, "hg", () => answer(phone, "hg", intent, leadId, text, msg));
  }

  // 3) Every "Hi" / "Hello" / "Namaste" starts with the language question (owner's rule), then the welcome buttons.
  if (intent === "greeting" && msg?.type === "text") {
    await sendWhatsappButtons(phone, LANG_PICKER, LANG_BUTTONS);
    await remember(phone, leadId, "ask lang", "greeting");
    return { intent, lang: state.lang, alertTeam: input.isNewLead, summary: "said hi – asked language" };
  }

  // 4) Language from their writing: Hindi script means they read Hindi, so no question needed. Someone chatting in
  //    English who starts writing in Hindi is switched to Hindi automatically.
  if (msg?.type === "text" && hasDevanagari(text) && state.lang !== "hi") {
    if (intent === "unknown" && !state.lang && text.trim().split(/\s+/).length <= 3) intent = "greeting";
    if (state.askArea && (intent === "unknown" || RX.pin.test(text)) && looksLikeArea(text)) intent = "area";
    return rememberWhile(phone, leadId, "hi", () => answer(phone, "hi", intent, leadId, text, msg));
  }

  //    Same for Hindi in English letters ("kitna kharcha aayega") → Hinglish, unless they chose हिंदी themselves.
  if (msg?.type === "text" && isHinglish(text) && state.lang !== "hi" && state.lang !== "hg") {
    if (state.askArea && (intent === "unknown" || RX.pin.test(text)) && looksLikeArea(text)) intent = "area";
    return rememberWhile(phone, leadId, "hg", () => answer(phone, "hg", intent, leadId, text, msg));
  }
  //    Our template messages are in Hinglish, so a tap on their buttons is answered in Hinglish straight away;
  //    a full English sentence is answered in English straight away.
  if (!state.lang) {
    const clear: Lang | null = msg?.type === "button" ? "hg" : msg?.type === "text" && isEnglishSentence(text) ? "en" : null;
    if (clear) {
      return rememberWhile(phone, leadId, clear, () => answer(phone, clear, intent, leadId, text, msg));
    }
  }

  // 5) No language yet: ask first, remember what they wanted.
  if (!state.lang) {
    if (intent === "refer") return { intent, lang: null, alertTeam: false, summary: "tapped Refer", startReferral: true };
    if (msg?.type === "reaction") return { intent: "thanks", lang: null, alertTeam: false, summary: "reacted" };
    if (!state.askLang) {
      await sendWhatsappButtons(phone, LANG_PICKER, LANG_BUTTONS);
      await remember(phone, leadId, "ask lang", intent);
      // Nobody is emailed yet: a call or visit is confirmed with a tap after the language question.
      return { intent, lang: null, alertTeam: false, summary: `first message (${intent}) – asked language` };
    }
    // Language buttons already sent and they wrote something else: carry on in the language of their text.
    const guess: Lang = hasDevanagari(text) ? "hi" : "en";
    if (intent === "unknown" || intent === "thanks") intent = "greeting";
    return rememberWhile(phone, leadId, guess, () => answer(phone, guess, intent, leadId, text, msg));
  }

  // 6) We asked for their area / PIN for a site visit and this isn't another request: save it.
  if (state.askArea && msg?.type === "text" && (intent === "unknown" || RX.pin.test(text)) && looksLikeArea(text)) {
    return answer(phone, state.lang, "area", leadId, text, msg);
  }

  return answer(phone, state.lang, intent, leadId, text, msg);
}

// ---------------------------------------------------------------------------------------------
// Free follow-ups inside the 24-hour window (who and when: src/lib/engage.ts)
// ---------------------------------------------------------------------------------------------

const REFER_IMAGE = `${SITE}/marketing/refer-and-earn.jpg`;
/** Pictures for the follow-ups (JPG: WhatsApp doesn't accept WebP). */
const IMG = {
  waitLoss: `${SITE}/marketing/wa/wait-loss.jpg`,
  zeroDown: `${SITE}/marketing/wa/zero-down.jpg`,
  afterVisit: `${SITE}/marketing/wa/after-visit.jpg`,
  family: `${SITE}/marketing/wa/family.jpg`,
  teamVan: `${SITE}/marketing/wa/team-van.jpg`,
  van: `${SITE}/marketing/wa/van.jpg`,
};

// Subsidy facts (pmsuryaghar.gov.in, 14 Dec 2026): new applications stop at the 1 crore limit and reopen in small
// batches of slots; the scheme ends 31 March 2027. Keep this wording true if the portal changes.
const NUDGE: Record<Lang, { more: string; visit: string; price: string; emi: string; friendName: string; friendPhone: (f: string) => string; offer: string; h16: string; evening: string; last: string } & Record<StatusKind, string>> = {
  en: {
    more: "⏳ *Please don't wait too long!*\n\nSubsidy forms open only for a short time, then they close. If you delay, you could lose *₹1,08,000*.\n\nBook now, so your form goes in on time 👇",
    visit: "🏠 *Your FREE site visit is not booked yet!*\n\nTo book your *FREE site visit and call*, just tap *✅ Yes, book visit* below 👇",
    price: "☀️ You asked about the solar price. 😊\n\nWe will tell you the exact price for your home at a *FREE visit*.\n\nSubsidy forms open only for a short time. If you delay, you could lose *₹1,08,000* 👇",
    emi: "💰 You asked about *₹0 down payment*. 😊\n\nAt a *FREE visit*, our team will tell you the monthly EMI for your home.\n\nShall we book it now? 👇",
    visit1: "🏠 *Your site visit is done. What have you decided?* 😊\n\nAny question about the price, subsidy or EMI? Just ask us.\n\nTo get solar, tap *✅ Yes, call me* below 👇",
    visit2: "⏳ *Waiting longer = you could lose ₹1,08,000!*\n\nSubsidy forms open only for a short time, then they close.\n\nYour visit is already done. Now we only need your *yes* 👇",
    visit3: "🙏 *This is our last reminder.*\n\nThe *₹1,08,000* subsidy is only till *March 2027*. Finalise your solar now, so you don't miss it.\n\nWorried about the budget? You can get solar with *₹0 down payment* 👇",
    ni1: "😊 *No problem, the choice is yours!*\n\nJust look at this once 👇\n\n❌ *Electricity bill:* you pay it every month, for ever\n✅ *Solar EMI:* you pay it for a few years, then the savings are yours\n\nIn most homes the EMI is less than the current bill, and you can start with *₹0 down payment*.\n\nWant to see how much *your home* can save? We check it *FREE* 👇",
    ni2: "⏳ *If you change your mind later, you could lose ₹1,08,000!*\n\nThe government subsidy is only till *March 2027*, and forms open only for a short time.\n\nUse the *FREE visit* just to get the details. You don't have to buy 👇",
    won: "🎉 *Thank you for choosing Kailash Solar!*\n\nWelcome to our solar family. ☀️\n\n🎁 *Now refer a friend and get ₹3,000!*\nRefer a friend, relative or neighbour. You get *₹3,000* as soon as their solar is installed 👇",
    evening: "🏠 *Thinking about solar for your home?*\n\nTalk to your family this evening. Our engineer will check your roof and electricity bill for *FREE* and tell you the exact price.\n\nTo book, tap *✅ Yes, book visit* below 👇",
    h16: "🏠 *Don't be late for the subsidy!*\n\nWhen the subsidy form opens, we can fill it straight away for homes whose visit is already done.\n\nDon't miss *₹1,08,000*. Book your *FREE visit* today 👇",
    last: "🙏 *This is our last reminder.*\n\nIf you want solar, book your *FREE visit* now. Then you won't be late for the *₹1,08,000* subsidy.\n\nIt takes just one tap 👇",
    friendName: "🎁 Your referral is almost done!\nJust type your friend's *name*. You get *₹3,000* when they install solar.",
    friendPhone: (f) => `🎁 Your referral is almost done!\nJust type *${f}*'s *mobile number*. You get *₹3,000* when they install solar.`,
    offer:
      "🎁 *Refer a friend and get ₹3,000!*\n\nRefer a friend, relative or neighbour to Kailash Solar. You get *₹3,000* as soon as their solar is installed.",
  },
  hi: {
    more: "⏳ *ज़्यादा इंतज़ार न करें!*\n\nसब्सिडी के फॉर्म थोड़े समय के लिए ही खुलते हैं, फिर बंद हो जाते हैं। देर की तो *₹1,08,000* का घाटा हो सकता है।\n\nअपना फॉर्म समय पर भरवाने के लिए अभी बुक करें 👇",
    visit: "🏠 *आपकी फ्री साइट विज़िट अभी बुक नहीं हुई है!*\n\n*फ्री साइट विज़िट और कॉल* बुक करने के लिए नीचे *✅ हाँ, बुक करें* दबाएं 👇",
    price: "☀️ आपने सोलर की कीमत पूछी थी। 😊\n\nआपके घर की सही कीमत हम *फ्री विज़िट* पर बताएंगे।\n\nसब्सिडी के फॉर्म थोड़े समय के लिए ही खुलते हैं। देर की तो *₹1,08,000* का घाटा हो सकता है 👇",
    emi: "💰 आपने *₹0 डाउन पेमेंट* के बारे में पूछा था। 😊\n\n*फ्री विज़िट* पर हमारी टीम बताएगी कि आपके घर की EMI कितनी बनेगी।\n\nअभी बुक करें? 👇",
    visit1: "🏠 *आपकी साइट विज़िट हो चुकी है। अब क्या सोचा?* 😊\n\nकीमत, सब्सिडी या EMI का कोई सवाल हो तो हमसे पूछें।\n\nसोलर लगवाना है तो नीचे *✅ हाँ, कॉल करें* दबाएं 👇",
    visit2: "⏳ *ज़्यादा इंतज़ार = ₹1,08,000 का घाटा हो सकता है!*\n\nसब्सिडी के फॉर्म थोड़े समय के लिए ही खुलते हैं, फिर बंद हो जाते हैं।\n\nआपकी विज़िट हो चुकी है। अब बस आपकी *हाँ* चाहिए 👇",
    visit3: "🙏 *यह हमारा आख़िरी reminder है।*\n\n*₹1,08,000* की सब्सिडी सिर्फ़ *मार्च 2027* तक है। अपना सोलर अभी फाइनल करें, ताकि सब्सिडी छूट न जाए।\n\nबजट की टेंशन है? *₹0 डाउन पेमेंट* पर भी सोलर लग सकता है 👇",
    ni1: "😊 *कोई बात नहीं, फैसला आपका है!*\n\nबस एक बार यह देख लें 👇\n\n❌ *बिजली का बिल:* हर महीने देना है, हमेशा\n✅ *सोलर की EMI:* कुछ साल देनी है, फिर बचत आपकी\n\nज़्यादातर घरों में EMI अभी के बिल से कम होती है, और शुरुआत *₹0 डाउन पेमेंट* से हो सकती है।\n\n*आपके घर* की कितनी बचत होगी? *फ्री* में चेक करवाएं 👇",
    ni2: "⏳ *बाद में मन बदला तो ₹1,08,000 का घाटा हो सकता है!*\n\nसरकारी सब्सिडी सिर्फ़ *मार्च 2027* तक है, और फॉर्म थोड़े समय के लिए ही खुलते हैं।\n\n*फ्री विज़िट* में सिर्फ़ जानकारी लें। सोलर लगवाना ज़रूरी नहीं 👇",
    won: "🎉 *Kailash Solar को चुनने के लिए Thank you!*\n\nहमारी सोलर फैमिली में आपका स्वागत है। ☀️\n\n🎁 *अब दोस्त को refer करें और ₹3,000 पाएं!*\nदोस्त, रिश्तेदार या पड़ोसी को refer करें। उनका सोलर install होते ही आपको *₹3,000* मिलेंगे 👇",
    evening: "🏠 *घर के लिए सोलर सोच रहे हैं?*\n\nआज शाम घर पर सबसे बात कर लें। हमारे इंजीनियर आपकी छत और बिजली का बिल *फ्री* में चेक करके सही कीमत बताएंगे।\n\nबुक करने के लिए नीचे *✅ हाँ, बुक करें* दबाएं 👇",
    h16: "🏠 *सब्सिडी में पीछे न रह जाएं!*\n\nसब्सिडी का फॉर्म खुलते ही हम उन घरों का फॉर्म तुरंत भर सकते हैं, जिनकी विज़िट हो चुकी है।\n\n*₹1,08,000* का मौका न छोड़ें। आज ही *फ्री विज़िट* बुक करें 👇",
    last: "🙏 *यह हमारा आख़िरी reminder है।*\n\nसोलर लगवाना है तो अभी *फ्री विज़िट* बुक कर लें, ताकि *₹1,08,000* की सब्सिडी में देर न हो।\n\nबस एक बटन दबाना है 👇",
    friendName: "🎁 आपका referral बस पूरा होने वाला है!\nअपने दोस्त का *नाम* लिख दें। उनके घर सोलर लगने पर आपको *₹3,000* मिलेंगे।",
    friendPhone: (f) => `🎁 आपका referral बस पूरा होने वाला है!\n*${f}* जी का *मोबाइल नंबर* लिख दें। उनके घर सोलर लगने पर आपको *₹3,000* मिलेंगे।`,
    offer:
      "🎁 *Refer करें और ₹3,000 पाएं!*\n\nअपने दोस्त, रिश्तेदार या पड़ोसी को Kailash Solar refer करें। उनका सोलर install होते ही आपको *₹3,000* मिलेंगे।",
  },
  hg: {
    more: "⏳ *Zyada wait na karein!*\n\nSubsidy ke form thode time ke liye hi khulte hain, phir band ho jaate hain. Der ki toh *₹1,08,000* ka loss ho sakta hai.\n\nApna form time par bharwane ke liye abhi book karein 👇",
    visit: "🏠 *Aapki FREE site visit abhi book nahi hui hai!*\n\n*FREE site visit aur call* book karne ke liye neeche *✅ Haan, book karein* dabayein 👇",
    price: "☀️ Aapne solar ki price poochi thi. 😊\n\nAapke ghar ki sahi price hum *FREE visit* par batayenge.\n\nSubsidy ke form thode time ke liye hi khulte hain. Der ki toh *₹1,08,000* ka loss ho sakta hai 👇",
    emi: "💰 Aapne *₹0 down payment* ke baare mein poocha tha. 😊\n\n*FREE visit* par hamari team batayegi ki aapke ghar ki EMI kitni banegi.\n\nAbhi book karein? 👇",
    visit1: "🏠 *Aapki site visit ho chuki hai. Ab kya socha?* 😊\n\nPrice, subsidy ya EMI ka koi sawaal ho toh humse poochein.\n\nSolar lagwana hai toh neeche *✅ Haan, call karein* dabayein 👇",
    visit2: "⏳ *Zyada wait = ₹1,08,000 ka loss ho sakta hai!*\n\nSubsidy ke form thode time ke liye hi khulte hain, phir band ho jaate hain.\n\nAapki visit ho chuki hai. Ab bas aapki *haan* chahiye 👇",
    visit3: "🙏 *Yeh hamara last reminder hai.*\n\n*₹1,08,000* ki subsidy sirf *March 2027* tak hai. Apna solar abhi final karein, taaki subsidy miss na ho.\n\nBudget ki tension hai? *₹0 down payment* par bhi solar lag sakta hai 👇",
    ni1: "😊 *Koi baat nahi, faisla aapka hai!*\n\nBas ek baar yeh dekh lein 👇\n\n❌ *Bijli ka bill:* har mahine dena hai, hamesha\n✅ *Solar ki EMI:* kuch saal deni hai, phir bachat aapki\n\nZyadatar gharon mein EMI abhi ke bill se kam hoti hai, aur shuruaat *₹0 down payment* se ho sakti hai.\n\n*Aapke ghar* ki kitni bachat hogi? *FREE* mein check karwayein 👇",
    ni2: "⏳ *Baad mein mann badla toh ₹1,08,000 ka loss ho sakta hai!*\n\nSarkari subsidy sirf *March 2027* tak hai, aur form thode time ke liye hi khulte hain.\n\n*FREE visit* mein sirf jaankari lein. Solar lagwana zaroori nahi 👇",
    won: "🎉 *Kailash Solar ko choose karne ke liye Thank you!*\n\nHamari solar family mein aapka welcome hai. ☀️\n\n🎁 *Ab dost ko refer karein aur ₹3,000 paayein!*\nDost, relative ya padosi ko refer karein. Unka solar install hote hi aapko *₹3,000* milenge 👇",
    evening: "🏠 *Ghar ke liye solar soch rahe hain?*\n\nAaj shaam family se baat kar lein. Hamare engineer aapki chhat aur bijli ka bill *FREE* mein check karke sahi price batayenge.\n\nBook karne ke liye neeche *✅ Haan, book karein* dabayein 👇",
    h16: "🏠 *Subsidy mein peeche na reh jayein!*\n\nSubsidy ka form khulte hi hum un gharon ka form jaldi bhar sakte hain, jinki visit ho chuki hai.\n\n*₹1,08,000* miss na karein. Aaj hi *FREE visit* book karein 👇",
    last: "🙏 *Yeh hamara last reminder hai.*\n\nSolar lagwana hai toh abhi *FREE visit* book kar lein, taaki *₹1,08,000* ki subsidy mein der na ho.\n\nBas ek button dabana hai 👇",
    friendName: "🎁 Aapka referral bas poora hone wala hai!\nApne dost ka *naam* likh dein. Unke ghar solar lagne par aapko *₹3,000* milenge.",
    friendPhone: (f) => `🎁 Aapka referral bas poora hone wala hai!\n*${f}* ji ka *mobile number* likh dein. Unke ghar solar lagne par aapko *₹3,000* milenge.`,
    offer:
      "🎁 *Refer karein aur ₹3,000 paayein!*\n\nApne dost, relative ya padosi ko Kailash Solar refer karein. Unka solar install hote hi aapko *₹3,000* milenge.",
  },
};

/**
 * Sends one free follow-up (normal message, never a paid template). Each one has a picture (owner, 17 Dec 2026);
 * if WhatsApp refuses it, the same message goes out without the picture.
 */
export async function sendNudge(phone: string, lang: Lang, nudge: Nudge, callback?: string, withImage = true) {
  const sent = await sendNudgeWith(phone, lang, nudge, withImage, callback);
  return sent.ok || !withImage ? sent : sendNudgeWith(phone, lang, nudge, false, callback);
}

async function sendNudgeWith(phone: string, lang: Lang, nudge: Nudge, withImage: boolean, callback?: string) {
  const send = (body: string, buttons: Btn[], image: string) => sendWhatsappButtons(phone, body, buttons, withImage ? image : undefined, callback);
  const t = NUDGE[lang];
  const b = B[lang];
  if (nudge.kind === "offer") return send(t.offer, [b.refer, nudge.customer ? b.call : b.visit, b.menu], REFER_IMAGE);
  // After the team's status (visit done / not interested / won).
  const goCall = { id: "bot_go_call", title: b.callAgain.title };
  const goVisit = { id: "bot_go_visit", title: b.visitYes.title };
  if (nudge.kind === "won") return send(t.won, [b.refer, b.call, b.menu], REFER_IMAGE);
  if (nudge.kind === "visit1") return send(t.visit1, [goCall, b.emi, b.price], IMG.afterVisit);
  if (nudge.kind === "visit2" || nudge.kind === "visit3") return send(t[nudge.kind], [goCall, b.emi], nudge.kind === "visit2" ? IMG.waitLoss : IMG.zeroDown);
  if (nudge.kind === "ni1") return send(t.ni1, [goVisit, b.emi, b.price], IMG.zeroDown);
  if (nudge.kind === "ni2") return send(t.ni2, [goVisit, b.price], IMG.waitLoss);
  if (nudge.kind === "evening") return send(t.evening, [b.visitYes, b.price, b.call], IMG.family);
  if (nudge.kind === "16h") return send(t.h16, [b.visit, b.price, b.call], IMG.teamVan);
  if (nudge.kind === "last") return send(t.last, [b.visit, b.call, b.menu], IMG.van);
  if (nudge.referral) {
    const { step, friend } = nudge.referral;
    return send(step === "ask phone" && friend ? t.friendPhone(friend) : t.friendName, [b.menu], REFER_IMAGE);
  }
  // Asked to confirm a visit but never tapped: one tap books it.
  if (nudge.topic === "visit") return send(t.visit, [b.visitYes, b.call, b.menu], IMG.afterVisit);
  if (nudge.topic === "price") return send(t.price, [b.visit, b.emi, b.call], IMG.waitLoss);
  if (nudge.topic === "emi") return send(t.emi, [b.visit, b.price, b.call], IMG.zeroDown);
  return send(t.more, [b.visit, b.price, b.call], IMG.waitLoss);
}

/**
 * Paid versions (Meta marketing templates, Hinglish, same text and picture as the free ones) for when the 24 hours
 * are closed. Template buttons can't have emojis; the payload is the same id as on the free message.
 */
const PAID: Partial<Record<StatusKind, { template: string; image: string; buttons: string[] }>> = {
  visit1: { template: "kailash_visit_done_followup", image: IMG.afterVisit, buttons: ["bot_go_call", "bot_emi", "bot_price"] },
  ni1: { template: "kailash_not_interested_followup", image: IMG.zeroDown, buttons: ["bot_go_visit", "bot_emi", "bot_price"] },
  won: { template: "kailash_won_thank_you", image: REFER_IMAGE, buttons: ["bot_refer", "bot_call", "bot_menu"] },
};

/** Short UTILITY messages (no offer, no promotion): used only when WhatsApp blocks the marketing one. */
const BACKUP: Partial<Record<StatusKind, { template: string; buttons: string[] }>> = {
  visit1: { template: "kailash_visit_complete_update", buttons: ["bot_menu", "bot_go_call"] },
  ni1: { template: "kailash_enquiry_closed_update", buttons: ["bot_close_yes", "bot_close_no"] }, // "Haan, band kar do" / "Nahi, abhi nahi"
  won: { template: "kailash_order_confirmed_update", buttons: ["bot_menu", "bot_call"] },
};

/** Not sent if Meta has not approved it, or has moved it to marketing (it would be blocked the same way). */
export async function sendBackup(phone: string, kind: string, name: string, callback: string): Promise<SendResult | null> {
  const t = BACKUP[kind as StatusKind];
  if (!t || !(await isTemplateApproved(t.template, "UTILITY"))) return null;
  return sendWhatsappTemplate(phone, t.template, "en", [
    { type: "body", parameters: [{ type: "text", text: greetingName(name) }] },
    ...t.buttons.map((id, i) => ({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload: id }] })),
  ], callback);
}

export async function paidReady(kind: StatusKind): Promise<boolean> {
  const t = PAID[kind];
  return Boolean(t && (await isTemplateApproved(t.template)));
}

/** `callback` comes back in Meta's delivery status, so a message that was not delivered can be tried again. */
export async function sendPaid(phone: string, kind: StatusKind, callback?: string): Promise<SendResult> {
  const t = PAID[kind];
  if (!t) return { ok: false, error: `no paid template for ${kind}` };
  return sendWhatsappTemplate(phone, t.template, "en", [
    { type: "header", parameters: [{ type: "image", image: { link: t.image } }] },
    ...t.buttons.map((id, i) => ({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload: id }] })),
  ], callback);
}

/** The customer never picked a language: continue in Hinglish and remember it, so buttons don't ask again. */
export const rememberLang = (phone: string, leadId: string, lang: Lang) => remember(phone, leadId, "lang", lang);
