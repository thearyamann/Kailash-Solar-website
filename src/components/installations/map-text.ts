// Text for /our-installations in English and Hindi.
// Hindi wording is a DRAFT waiting for the owner's approval: until HINDI_APPROVED is true,
// Hindi shows only with ?lang=hi in the link (for review), never automatically.
export const HINDI_APPROVED = false;

export type MapLang = "en" | "hi";

const REGION_HI: Record<string, string> = { All: "सभी", Meerut: "मेरठ", Modipuram: "मोदीपुरम", Modinagar: "मोदीनगर" };

export const MAP_TEXT = {
  en: {
    live: "Live map · installed homes",
    h1a: "Meerut runs on",
    h1b: "Kailash Solar.",
    intro: (n: number) => `Meerut's No.1 solar company. ${n}+ homes powered across Meerut, Modipuram & Modinagar. Tap any home to see it.`,
    homes: "Homes",
    capacity: "Capacity",
    savedYr: "Saved / yr",
    region: (r: string) => r,
    sizeAll: "All",
    search: "Find your colony",
    nearMe: "Near me",
    nHomes: (n: number) => `${n} ${n === 1 ? "home" : "homes"}`,
    homesWord: (n: number) => (n === 1 ? "home" : "homes"),
    noResult: "No homes listed there yet. Kailash still installs across Meerut.",
    bookAVisit: "Book a visit",
    isNew: "New",
    noFilter: "No homes match these filters yet.",
    topBar: (n: number, kw: number) => [`${n} homes`, "powered ·", `${kw} kW`] as const,
    homesIn: (place: string) => ["Kailash homes", place] as const,
    placeIn: (area: string) => `in ${area}`,
    placeNear: "within 2 km of you",
    nearby: "Nearby:",
    beFirst: "Be the first Kailash home here",
    nearest: "Nearest:",
    show: (area: string) => `Show ${area}`,
    farTitle: "We still come to you",
    farSub: "Book a free visit and our team will check your roof.",
    startTitle: "Find Kailash homes near you",
    startSub: "Pick your area, or use your location.",
    offTitle: "Location is off",
    offSub: "Pick your area to see Kailash homes near you.",
    legendArea: "Kailash service area",
    legendHome: "Installed home",
    book: "Book free visit now",
    seeAll: (n: number) => `See all ${n} homes`,
    showMap: "Show map",
    cardTitle: (kw: number, area: string) => `${kw} kW home in ${area}`,
    installed: "Installed",
    panels: "Panels",
    saves: "Saves about",
    perYr: "/yr",
    subsidy: "Subsidy",
    getThis: (area: string) => `Get this in ${area}`,
    onGrid: "On-grid",
    locale: "en-IN",
  },
  hi: {
    live: "लाइव मैप · सोलर लगे घर",
    h1a: "मेरठ चलता है",
    h1b: "कैलाश सोलर से।",
    intro: (n: number) => `मेरठ की नंबर 1 सोलर कंपनी। मेरठ, मोदीपुरम और मोदीनगर में ${n}+ घरों में सोलर लगाया। कोई भी घर टैप करके देखें।`,
    homes: "घर",
    capacity: "क्षमता",
    savedYr: "बचत / साल",
    region: (r: string) => REGION_HI[r] ?? r,
    sizeAll: "सभी",
    search: "अपनी कॉलोनी खोजें",
    nearMe: "मेरे पास",
    nHomes: (n: number) => `${n} घर`,
    homesWord: (_n: number) => "घर",
    noResult: "यहाँ अभी कोई घर नहीं दिखा। कैलाश पूरे मेरठ में सोलर लगाता है।",
    bookAVisit: "विज़िट बुक करें",
    isNew: "नया",
    noFilter: "इन फ़िल्टर में अभी कोई घर नहीं है।",
    topBar: (n: number, kw: number) => [`${n} घर`, "में सोलर ·", `${kw} kW`] as const,
    homesIn: (place: string) => [place, "कैलाश के घर"] as const,
    placeIn: (area: string) => `${area} में`,
    placeNear: "आपसे 2 km के अंदर",
    nearby: "पास में:",
    beFirst: "यहाँ पहला कैलाश सोलर घर आपका हो",
    nearest: "सबसे पास:",
    show: (area: string) => `${area} देखें`,
    farTitle: "हम आपके पास भी आते हैं",
    farSub: "फ्री विज़िट बुक करें, हमारी टीम आपकी छत देखेगी।",
    startTitle: "अपने पास के कैलाश सोलर घर देखें",
    startSub: "अपना एरिया चुनें या लोकेशन चालू करें।",
    offTitle: "लोकेशन बंद है",
    offSub: "अपना एरिया चुनें और पास के कैलाश घर देखें।",
    legendArea: "कैलाश सर्विस एरिया",
    legendHome: "सोलर लगा घर",
    book: "अभी फ्री विज़िट बुक करें",
    seeAll: (n: number) => `सभी ${n} घर देखें`,
    showMap: "मैप देखें",
    cardTitle: (kw: number, area: string) => `${area} में ${kw} kW सोलर घर`,
    installed: "लगाया गया",
    panels: "पैनल",
    saves: "लगभग बचत",
    perYr: "/साल",
    subsidy: "सब्सिडी",
    getThis: (area: string) => `${area} में भी लगवाएं`,
    onGrid: "ऑन-ग्रिड",
    locale: "hi-IN",
  },
};

export type MapText = (typeof MAP_TEXT)["en"];

export function detectMapLang(): MapLang {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("lang");
    if (fromUrl === "hi" || fromUrl === "en") return fromUrl;
    if (!HINDI_APPROVED) return "en";
    const saved = localStorage.getItem("kailash_lang");
    if (saved === "hi" || saved === "en") return saved;
    const primary = (navigator.languages && navigator.languages[0]) || navigator.language || "";
    return primary.toLowerCase().startsWith("hi") ? "hi" : "en";
  } catch {
    return "en";
  }
}
