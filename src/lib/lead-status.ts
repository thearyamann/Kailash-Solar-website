/**
 * Zoho lead statuses (set up 4 Dec 2026). The team moves each lead through these;
 * the ads-signals cron sends the marked ones to Meta and Google as "good lead" signals.
 */
export const LEAD_STATUS = {
  NEW: "New",
  NOT_REACHABLE: "Not Reachable",
  CALL_BACK: "Call Back Later",
  QUALIFIED: "Qualified",
  VISIT_SCHEDULED: "Site Visit Scheduled",
  VISIT_DONE: "Site Visit Done",
  QUOTATION_SENT: "Quotation Sent",
  WON: "Won - Order Confirmed",
  NOT_QUALIFIED: "Not Qualified",
  NOT_INTERESTED: "Not Interested",
  JUNK: "Junk / Fake",
} as const;

/** Statuses where no reminder or follow-up should go out (old names kept for older records). */
export const NO_FOLLOWUP_STATUSES = [
  "junk / fake", "not qualified", "not interested", "site visit scheduled", "site visit done",
  "quotation sent", "won - order confirmed",
  "junk lead", "lost lead",
];

/** Website form bill choice → Zoho "Monthly Bill" (the renamed Rating field). */
export function monthlyBillLabel(bill: string | null | undefined): string | undefined {
  const s = (bill || "").trim().replace(/^₹/, "");
  const map: Record<string, string> = {
    "< 1500": "Below ₹1,500", "1500 - 2500": "₹1,500 – 2,500", "2500 - 5000": "₹2,500 – 5,000", "> 5000": "Above ₹5,000",
    "Less than ₹1500": "Below ₹1,500", "₹1500 - ₹2500": "₹1,500 – 2,500", "₹2500 - ₹4000": "₹2,500 – 5,000",
    "₹4000 - ₹8000": "Above ₹5,000", "More than ₹8000": "Above ₹5,000",
  };
  if (map[s]) return map[s];
  const n = Number(s.replace(/[₹,\s]/g, ""));
  if (Number.isFinite(n) && n > 0) return n < 1500 ? "Below ₹1,500" : n < 2500 ? "₹1,500 – 2,500" : n <= 5000 ? "₹2,500 – 5,000" : "Above ₹5,000";
  return undefined;
}
