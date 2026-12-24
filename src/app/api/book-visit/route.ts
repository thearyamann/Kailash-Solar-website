import { techAlert } from "@/lib/tech-alert";
import { NextRequest, NextResponse } from "next/server";
import {
  addNoteToZohoLead,
  fetchLeadNoteTitles,
  addTagsToZohoLead,
  createZohoLeadOnce,
  findZohoLeadByPhone,
  hasZohoCredentials,
  updateZohoLead,
} from "@/lib/zoho";
import { sendLeadConfirmation, sendTeamLeadAlert } from "@/lib/whatsapp";
import { istNowString, toWhatsappNumber } from "@/lib/env";
import { claimEmail, emailedWithin, emailNoteTitle, leadEmailEnabled, sendLeadEmail, websiteTask } from "@/lib/lead-email";
import { LEAD_STATUS, monthlyBillLabel } from "@/lib/lead-status";
import { BLOCKED_AREA_MESSAGE, textHasBlockedArea } from "@/lib/pincode";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

// Which website form the lead came from. Only "book_visit" counts as a booked site visit.
const SOURCES: Record<string, { label: string; leadSource: string }> = {
  book_visit: { label: "Website – Book Free Site Visit", leadSource: "Website Book Visit Form" },
  consultation: { label: "Website – Free Consultation form", leadSource: "Website Consultation Form" },
  quote: { label: "Website – Solar Quote / Book Installation", leadSource: "Website Quote Form" },
  contact: { label: "Website – Contact Us form", leadSource: "Website Contact Form" },
};

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

// Short form names for the Zoho "Lead Source" field, e.g. "Meta Ads – Book Visit".
const FORM_SHORT: Record<string, string> = {
  book_visit: "Book Visit",
  consultation: "Consultation",
  quote: "Quote",
  contact: "Contact",
};

// Short channel names for the Zoho "Lead Source" field. Zoho's plan can't save tags through the
// API, so the ad/channel goes into Lead Source, where the team can see and filter it in the list.
function shortChannel(channel: string | undefined): string {
  if (!channel) return "Unknown source";
  if (channel === "Google Ads") return "Google Ads";
  if (channel.startsWith("Meta Ads")) return "Meta Ads";
  if (channel === "Google Search (free)") return "Google Search";
  if (channel === "Facebook/Instagram (free)") return "Facebook/Instagram";
  if (channel === "WhatsApp") return "WhatsApp";
  if (channel === "YouTube") return "YouTube";
  if (channel === "Direct / Unknown") return "Direct";
  return "Other";
}

// Short Zoho tags per channel (Zoho tag names must stay short); other channels go in the notes only.
const CHANNEL_TAGS: Record<string, string> = {
  "Google Ads": "Google Ads Lead",
  "Meta Ads (Facebook/Instagram)": "Meta Ads Lead",
  "Google Search (free)": "Google Organic Lead",
};

/**
 * Turns the browser's attribution (see lib/attribution.ts) into lines for Zoho / the team alert.
 * Everything is treated as untrusted text: only known fields, clipped, single-line.
 */
function describeAttribution(raw: unknown): { channel: string; lines: string[]; tag?: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const clean = (v: unknown, max = 120) => str(v).replace(/[\r\n\t]+/g, " ").slice(0, max);
  const touch = (t: any) => (t && typeof t === "object" ? t : null);
  const a = raw as { first?: unknown; last?: unknown };
  const last = touch(a.last) || touch(a.first);
  const first = touch(a.first);
  if (!last) return null;

  const channel = clean(last.channel, 60) || "Direct / Unknown";
  const lines = [
    `Lead Source (ad/channel): ${channel}`,
    clean(last.utm_campaign) && `Campaign: ${clean(last.utm_campaign)}`,
    clean(last.utm_term) && `Keyword: ${clean(last.utm_term)}`,
    clean(last.utm_content) && `Ad: ${clean(last.utm_content)}`,
    clean(last.utm_source) && `UTM: ${clean(last.utm_source)} / ${clean(last.utm_medium) || "-"}`,
    clean(last.landing_page) && `Landing page: ${clean(last.landing_page)}`,
    clean(last.referrer, 200) && `Came from: ${clean(last.referrer, 200)}`,
    clean(last.gclid, 300) && `GCLID: ${clean(last.gclid, 300)}`,
    clean(last.gbraid, 300) && `GBRAID: ${clean(last.gbraid, 300)}`,
    clean(last.wbraid, 300) && `WBRAID: ${clean(last.wbraid, 300)}`,
    clean(last.fbclid, 300) && `FBCLID: ${clean(last.fbclid, 300)}`,
    first && first !== last && clean(first.channel, 60) && clean(first.channel, 60) !== channel
      ? `First visit came from: ${clean(first.channel, 60)}`
      : "",
  ].filter(Boolean) as string[];

  return { channel, lines, tag: CHANNEL_TAGS[channel] };
}

/**
 * Website Lead Endpoint: POST /api/book-visit
 * Used by every website form (Book Visit page/modal, Consultation, Quote, Contact):
 * 1. Creates or updates the lead in Zoho CRM (name, phone, PIN code, address)
 * 2. Tags it 'Hot Lead - Interested' / 'Website Lead' (+ 'Site Visit Booked' for bookings) so cold follow-ups STOP
 * 3. Sends an instant free-form WhatsApp alert with the lead's details to the Kailash Solar team number
 * 4. Sends the WhatsApp confirmation template to the customer (with an automatic backup)
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));

    const sourceKey = SOURCES[str(body.source)] ? str(body.source) : "book_visit";
    const source = SOURCES[sourceKey];
    const isBooking = sourceKey === "book_visit";

    const name = str(body.name || body.customer_name || body.fullName) || "Customer";
    const rawPhone = str(body.phone || body.mobile || body.phone1);
    const city = str(body.city) || "Meerut";
    const address = str(body.address);
    const pincode = str(body.pincode || body.pin_code || body.zip).replace(/\D/g, "").slice(0, 6);
    const preferredDate = str(body.preferred_date || body.visit_date || body.date);
    const plantSize = str(body.plant_size_kw || body.recommended_plant_size_kw);
    const monthlyBill = str(body.monthly_bill || body.monthlyBill);
    const message = str(body.message).slice(0, 500);

    // Areas the owner does not serve (also blocked in the forms): no lead, no alerts.
    if (textHasBlockedArea(address)) {
      return NextResponse.json({ success: false, error: BLOCKED_AREA_MESSAGE }, { status: 422, headers: corsHeaders });
    }

    if (!rawPhone) {
      return NextResponse.json({ success: false, error: "Phone number is required" }, { status: 400, headers: corsHeaders });
    }
    const waPhone = toWhatsappNumber(rawPhone);
    if (!waPhone) {
      return NextResponse.json(
        { success: false, error: "Please enter a valid 10-digit mobile number" },
        { status: 400, headers: corsHeaders }
      );
    }

    const nowStr = istNowString();
    const details = [
      `Form: ${source.label}`,
      preferredDate && `Preferred Date: ${preferredDate}`,
      pincode && `PIN Code: ${pincode}`,
      address && `Address: ${address}`,
      plantSize && `Plant Size: ${plantSize} kW`,
      monthlyBill && `Monthly Bill: ${monthlyBill}`,
      message && `Message: ${message}`,
    ].filter(Boolean) as string[];
    const attribution = describeAttribution(body.attribution);
    if (attribution) details.push("", ...attribution.lines);

    let leadId: string | undefined;
    let isNewLead = false;
    let alreadyEmailed = false;

    // Customer confirmation via approved templates: offer message first, utility backup (free-form text would not be delivered
    // because the customer has not messaged us in the last 24 hours). It doesn't need the Zoho ID,
    // so it starts now and runs alongside the CRM calls to keep the form fast.
    const ackPromise = sendLeadConfirmation(waPhone, name).then((ack) => {
      if (!ack.ok) console.error(`✗ Customer acknowledgement to +${waPhone} failed: ${ack.error}`);
    });

    // Follow-up Zoho writes (tags + note) run in parallel with the team alert below.
    const followUps: Promise<unknown>[] = [ackPromise];

    if (hasZohoCredentials()) {
      try {
        const existingLead = await findZohoLeadByPhone(waPhone);
        leadId = existingLead?.id;

        if (!leadId) {
          const made = await createZohoLeadOnce({
            Last_Name: name,
            Full_Name: name,
            Phone: `+${waPhone}`,
            City: city,
            Street: address || undefined,
            Zip_Code: pincode || undefined,
            Lead_Source: `${shortChannel(attribution?.channel)} – ${FORM_SHORT[sourceKey]}`,
            Lead_Status: LEAD_STATUS.NEW,
            Rating: monthlyBillLabel(monthlyBill), // Zoho "Monthly Bill"
            Description: `Came from: ${attribution?.channel || "Unknown"}\n${source.label} submitted on ${nowStr}.\n${details.join("\n")}`,
          });
          leadId = made.id;
          isNewLead = made.created;
          console.log(`✓ ${made.created ? "Created new" : "Same person saved a moment ago, using"} lead in Zoho CRM for ${name} (ID: ${leadId})`);
        }
        if (!isNewLead) {
          console.log(`✓ Found existing lead in Zoho CRM for ${name} (ID: ${leadId})`);
          // One email per person (owner's rule): already emailed today → this form is saved in Zoho only.
          if (emailedWithin(await fetchLeadNoteTitles(leadId))) alreadyEmailed = true;
          const updates: Record<string, string> = {};
          if (pincode) updates.Zip_Code = pincode;
          if (address) updates.Street = address;
          // Don't touch the status the team set; only fill the bill if it's empty.
          if (!existingLead?.Rating && monthlyBillLabel(monthlyBill)) updates.Rating = monthlyBillLabel(monthlyBill)!;
          if (Object.keys(updates).length) await updateZohoLead(leadId, updates);
        }

        // Tag in Zoho CRM to immediately stop cold follow-ups, and add the note (both in parallel)
        const id = leadId;
        followUps.push(
          addTagsToZohoLead(id, [
            ...(isBooking
              ? ["Hot Lead - Interested", "Website Lead", "Site Visit Booked", "Site Visit Scheduled"]
              : ["Hot Lead - Interested", "Website Lead"]),
            ...(attribution?.tag ? [attribution.tag] : []),
          ]).catch((e) => console.error("Zoho tag error:", e)),
          addNoteToZohoLead(
            id,
            isBooking ? "Website Site Visit Booked" : `Website Lead: ${source.label}`,
            `Customer submitted ${source.label} on ${nowStr}.\n${details.join("\n")}`
          ).catch((e) => console.error("Zoho note error:", e))
        );
      } catch (zohoErr) {
        // The team alert below still goes out so the lead is never lost.
        console.error("Zoho CRM sync error:", zohoErr);
        await techAlert("form-zoho", "A website lead was not saved in Zoho", "The lead was still sent to your lead email. Please add it in Zoho by hand.", String((zohoErr as any)?.message || zohoErr)).catch(() => false);
      }
    } else {
      console.log("[Local / Mock Mode] Zoho credentials not provided, generating mock lead ID.");
    }

    if (!alreadyEmailed && !claimEmail(waPhone)) alreadyEmailed = true;
    if (alreadyEmailed) console.log(`[Lead email] ${name} was already emailed today – saved in Zoho only`);
    else if (leadId) followUps.push(addNoteToZohoLead(leadId, emailNoteTitle(isBooking ? "website visit" : "website"), "Team emailed: website form").catch(() => false));

    // Instant free-form alert to the Kailash Solar team number
    const teamAlert = alreadyEmailed ? Promise.resolve() : sendTeamLeadAlert({
      name,
      phone: waPhone,
      city,
      pincode,
      address,
      message,
      extra: [
        preferredDate && `📅 *Preferred Visit Date:* ${preferredDate}`,
        plantSize && `⚡ *Solar Plant:* ${plantSize} kW`,
        monthlyBill && `💡 *Monthly Bill:* ${monthlyBill}`,
        attribution &&
          `📣 *Came from:* ${attribution.channel}` +
            (attribution.lines.find((l) => l.startsWith("Keyword: "))
              ? ` (${attribution.lines.find((l) => l.startsWith("Keyword: "))})`
              : ""),
      ]
        .filter(Boolean)
        .join("\n"),
      source: source.label,
      leadId,
      isNewLead,
    }).catch((e) => console.error("Team lead alert error:", e));

    // Lead email from our own server, with the source in the subject (only when RESEND_API_KEY is set).
    const leadEmail = alreadyEmailed
      ? Promise.resolve(true) // counts as sent, so the browser doesn't send the old backup email
      : leadEmailEnabled()
      ? sendLeadEmail({
          shortSource: shortChannel(attribution?.channel),
          ...websiteTask(isBooking),
          name,
          phone: waPhone,
          pincode,
          address,
          monthlyBill,
          plantSize,
          preferredDate,
          message,
          submittedAt: nowStr,
          leadId,
        })
      : Promise.resolve(false);

    // Wait for everything together (not one after another) before answering the form.
    const [, emailResult] = await Promise.allSettled([teamAlert, leadEmail, ...followUps]);
    const emailSent = emailResult.status === "fulfilled" && emailResult.value === true;

    return NextResponse.json(
      {
        success: true,
        message: "Lead received and synced to Zoho CRM",
        lead_id: leadId || `ks_lead_${Date.now()}`,
        // Tells the browser not to send the old (Lovable) backup email as well.
        email_sent: emailSent,
      },
      { status: 200, headers: corsHeaders }
    );
  } catch (err: any) {
    console.error("Book visit handler error:", err);
    // Broken requests from robots are not a problem of the form.
    if (!(err instanceof SyntaxError)) await techAlert("form-failed", "The website form did not work for a customer", "Please test the booking form on the website.", String(err?.message || err)).catch(() => false);
    return NextResponse.json({ success: false, error: err.message }, { status: 500, headers: corsHeaders });
  }
}

/**
 * Handle CORS preflight options request
 */
export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders,
  });
}
