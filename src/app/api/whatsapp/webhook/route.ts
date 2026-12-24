import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { addNoteToZohoLead, addTagsToZohoLead, createZohoLeadOnce, fetchLeadNoteTitles, findZohoLeadByPhone, hasZohoCredentials } from "@/lib/zoho";
import { failedConfirmationName, sendLeadConfirmationBackup, sendTeamLeadAlert, showTyping, teamWhatsappNumber } from "@/lib/whatsapp";
import { istNowString, readEnv, toWhatsappNumber } from "@/lib/env";
import { sendTeamReminderList } from "@/lib/team-reminders";
import { chooseReferralLanguage, CONFIRM_BUTTON_IDS, confirmReferral, continueReferral, LANG_BUTTON_IDS, parseStep, startReferral, waitingForReferralConfirm } from "@/lib/referral-flow";
import { detectIntent, runBot, type BotResult } from "@/lib/whatsapp-bot";
import { claimEmail, CONFIRM_AGAIN_H, EMAIL_INTENTS, EMAIL_WINDOW_H, emailedWithin, emailNoteTitle, sendLeadEmail, whatsappTask } from "@/lib/lead-email";
import { TEAM_INTENTS, teamNoteTitle } from "@/lib/engage";
import { handleNotDelivered } from "@/lib/status-send";
import { techAlert, whatsappProblem } from "@/lib/tech-alert";
import { setOutboxLead, withOutbox } from "@/lib/outbox";
import { isCampaignStatus, saveCampaignStatus } from "@/lib/campaign-status";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

let teamListRunning = false;

/** Shortest time the "typing…" bubble stays visible before we answer. */
const MIN_TYPING_MS = 1000;

const OPT_OUT_PATTERN = /^\s*(stop|unsubscribe|band karo|mat bhejo|no more messages)\s*[.!]*\s*$/i;

// Meta retries webhooks it thinks failed; remember recent message IDs so retries don't create duplicate alerts.
const seenMessageIds = new Map<string, number>();
function alreadySeen(messageId: string | undefined): boolean {
  if (!messageId) return false;
  const now = Date.now();
  if (seenMessageIds.size > 2000) {
    seenMessageIds.forEach((at, id) => {
      if (now - at > 6 * 3600_000) seenMessageIds.delete(id);
    });
  }
  if (seenMessageIds.has(messageId)) return true;
  seenMessageIds.set(messageId, now);
  return false;
}

/** Verifies Meta's X-Hub-Signature-256 header when META_APP_SECRET is configured. */
function hasValidSignature(rawBody: string, signature: string | null): boolean {
  const appSecret = readEnv("META_APP_SECRET");
  if (!appSecret) return true;
  if (!signature?.startsWith("sha256=")) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function messageText(msg: any): string {
  return (
    msg.text?.body ||
    msg.button?.text ||
    msg.button?.payload ||
    msg.interactive?.button_reply?.title ||
    msg.interactive?.list_reply?.title ||
    msg.image?.caption ||
    msg.document?.caption ||
    msg.video?.caption ||
    (msg.type ? `[${msg.type} message]` : "")
  );
}

/**
 * Meta Webhook Verification (GET)
 * Meta calls this endpoint with hub.mode, hub.challenge, and hub.verify_token
 * to verify ownership of the callback URL.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");
  const verifyToken = readEnv("META_WEBHOOK_VERIFY_TOKEN", "kailash_solar_webhook_verify_2026");

  if (mode === "subscribe" && token === verifyToken) {
    console.log("✓ Meta WhatsApp Webhook verified successfully!");
    return new NextResponse(challenge, { status: 200 });
  }

  return new NextResponse("Forbidden", { status: 403 });
}

async function handleIncomingMessage(msg: any, contacts: any[]) {
  const fromPhone = toWhatsappNumber(msg.from) || String(msg.from || "");
  const text = messageText(msg);
  console.log(`[Incoming WhatsApp] From: +${fromPhone} | Type: ${msg.type} | Text: "${text}"`);

  // Messages from our own team number (e.g. to keep the 24h alert window open) are not leads.
  if (fromPhone === teamWhatsappNumber()) {
    // The team's "Hi" opens WhatsApp's free 24-hour window: reply with today's follow-up list.
    if (!hasZohoCredentials()) return;
    if (teamListRunning) return; // a second "Hi" while the list is being built
    teamListRunning = true;
    try {
      const r = await sendTeamReminderList(fromPhone);
      console.log(`[Team reminders] listed=${r.listed} messages=${r.sent}${r.error ? ` error=${r.error}` : ""}`);
    } catch (err) {
      console.error("[Team reminders] failed:", err);
    } finally {
      teamListRunning = false;
    }
    return;
  }

  // WhatsApp's own notices ("customer changed their number") are not messages.
  if (msg.type === "system") return;

  const profileName = contacts.find((c) => c.wa_id === msg.from)?.profile?.name || contacts[0]?.profile?.name || "Customer";

  // "typing…" shows on the customer's phone straight away (a reaction gets no reply, so no bubble).
  const startedAt = Date.now();
  if (msg.type !== "reaction") await showTyping(msg.id);

  // English / हिंदी button from the referral chat.
  const buttonId = msg.interactive?.button_reply?.id;
  const referralLang = (Object.keys(LANG_BUTTON_IDS) as Array<keyof typeof LANG_BUTTON_IDS>).find((l) => LANG_BUTTON_IDS[l] === buttonId);
  if (msg.type === "interactive" && referralLang) {
    await chooseReferralLanguage(fromPhone, referralLang, profileName);
    return;
  }

  const intent = detectIntent(msg, text);
  // Click-to-WhatsApp ad: Meta adds the ad to the customer's first message.
  const fromAd = msg.referral?.source_type === "ad";

  const isOptOut = intent === "optout" || OPT_OUT_PATTERN.test(text);
  const nowStr = istNowString();

  let lead: any = null;
  let leadId: string | null = null;
  let isNewLead = false;
  let noteTitles: string[] | null = null;
  // CRM notes/tags that the reply doesn't depend on: started now, finished after the customer has their answer.
  const background: Promise<unknown>[] = [];

  if (hasZohoCredentials()) {
    try {
      lead = await findZohoLeadByPhone(fromPhone);
      leadId = lead?.id || null;
      setOutboxLead(leadId);

      if (leadId) {
        noteTitles = await fetchLeadNoteTitles(leadId);

        // Yes / No under a referred friend's details.
        if (buttonId === CONFIRM_BUTTON_IDS.yes || buttonId === CONFIRM_BUTTON_IDS.no) {
          try {
            if (await confirmReferral(fromPhone, buttonId, profileName, { id: leadId, noteTitles })) return;
          } catch (err) {
            console.error("[Referral] confirm failed:", err);
          }
        }

        // Customer is in the middle of the referral chat (typing the friend's name or number). Only plain text that
        // isn't a clear request ("price?", "menu", "stop" …) is treated as a referral answer.
        // (While the Yes / No buttons are waiting, any typed reply gets the "please tap" reminder.)
        if (msg.type === "text" && !isOptOut && (intent === "unknown" || waitingForReferralConfirm(noteTitles))) {
          try {
            if (await continueReferral(fromPhone, text, profileName, { id: leadId, noteTitles })) return;
          } catch (err) {
            console.error("[Referral] flow error, falling back to normal handling:", err);
          }
        }

        // A shared contact card answers the referral question that is open (the friend's name or number).
        if (msg.type === "contacts") {
          try {
            const step = noteTitles.map(parseStep).filter((s) => s !== null).sort((a, b) => b!.at - a!.at)[0];
            const card = msg.contacts?.[0];
            const reply = step?.kind === "ask phone" ? card?.phones?.[0]?.phone || card?.phones?.[0]?.wa_id : step?.kind === "ask name" ? card?.name?.formatted_name : null;
            if (reply && (await continueReferral(fromPhone, String(reply), profileName, { id: leadId, noteTitles }))) return;
          } catch (err) {
            console.error("[Referral] contact card failed:", err);
          }
        }

        if (isOptOut) {
          background.push(
            addTagsToZohoLead(leadId, ["Opted Out"]),
            addNoteToZohoLead(leadId, "WhatsApp: Opted out", `Customer sent "${text}" on ${nowStr}. No more automated messages.`)
          );
        } else {
          background.push(
            addNoteToZohoLead(
              leadId,
              `WhatsApp: "${text.slice(0, 40)}"`,
              `Customer replied/sent on WhatsApp on ${nowStr}.\nMessage: ${text}\nSender: +${fromPhone}`
            ),
            addTagsToZohoLead(leadId, ["Hot Lead - Interested"])
          );
        }
      } else {
        // Unknown number: automatically create a new Lead in Zoho CRM
        const made = await createZohoLeadOnce({
          Last_Name: profileName,
          Full_Name: profileName,
          Phone: `+${fromPhone}`,
          Lead_Source: fromAd ? "Meta Ads – WhatsApp" : "Inbound WhatsApp Inquiry",
          Lead_Status: "New",
          Description: `New inbound WhatsApp message received on ${nowStr}: "${text}".`,
        });
        leadId = made.id;
        // Another message of the same person a second earlier already saved them: not new.
        isNewLead = made.created;
        setOutboxLead(leadId);
        noteTitles = [];
        background.push(
          addTagsToZohoLead(leadId, ["Active Lead", "Hot Lead - Interested", "Inbound WhatsApp"]),
          // The note is what marks this lead as "hot" (tags don't save on our Zoho plan).
          addNoteToZohoLead(
            leadId,
            `WhatsApp: "${text.slice(0, 40)}"`,
            `New inbound WhatsApp message on ${nowStr}.\nMessage: ${text}\nSender: +${fromPhone}`
          )
        );
        console.log(`✓ Created new Zoho Lead for inbound WhatsApp from ${profileName} (ID: ${leadId})`);
      }
    } catch (crmErr) {
      // Never lose the lead: the bot reply and team alert below still go out even if Zoho is down.
      console.error("Failed to sync WhatsApp message to Zoho CRM:", crmErr);
    }
  }

  // Let the typing bubble be seen for a moment, so the answer feels like a person wrote it.
  const pause = MIN_TYPING_MS - (Date.now() - startedAt);
  if (pause > 0) await new Promise((r) => setTimeout(r, pause));

  // Nobody operates this WhatsApp: the bot answers every message (see src/lib/whatsapp-bot.ts).
  let bot: BotResult;
  let botFailed = false;
  try {
    bot = await runBot({ phone: fromPhone, leadId, msg, text, noteTitles, isNewLead, leadStatus: lead?.Lead_Status });
  } catch (err) {
    console.error("[Bot] reply failed:", err);
    botFailed = true;
    await techAlert("bot-failed", "The WhatsApp bot could not answer a customer", "The customer was sent to you as a lead email. If this comes again, the bot needs a check.", String((err as any)?.message || err)).catch(() => false);
    bot = { intent, lang: null, alertTeam: true, summary: "sent a message (auto-reply FAILED – please reply)" };
  }
  console.log(`[Reply time] ${Date.now() - startedAt} ms`);
  // The team is calling this customer, so the automatic follow-ups stay quiet.
  if (leadId && (botFailed || (bot.alertTeam && TEAM_INTENTS.includes(bot.intent)))) {
    background.push(addNoteToZohoLead(leadId, teamNoteTitle(bot.intent), `Passed to the team: ${bot.summary}`));
  }
  await Promise.allSettled(background);
  console.log(`[Bot] +${fromPhone} intent=${bot.intent} lang=${bot.lang || "-"} alert=${bot.alertTeam} | ${bot.summary}`);

  if (bot.startReferral) {
    // Step-by-step chat: friend's name → friend's phone → thank-you (see src/lib/referral-flow.ts).
    if (bot.lang) await chooseReferralLanguage(fromPhone, bot.lang, profileName);
    else await startReferral(fromPhone, profileName);
    // No team alert yet: the team hears about it once the friend's name and number arrive (referral-flow.ts).
    return;
  }

  if (isOptOut) {
    console.log(`✓ +${fromPhone} opted out of WhatsApp follow-ups`);
    return;
  }

  // Owner's rule: the team hears only about real requests (call, visit, question …), once per person per day.
  // Chats the bot answers by itself (hi, price, EMI, menu) are saved in Zoho only.
  // Owner's rule (17 Dec 2026): no email without a confirming tap (call / visit), not even for people from our ads.
  // The only exception is when the bot itself failed, so nobody is lost.
  const needsTeam = botFailed || (bot.alertTeam && EMAIL_INTENTS.includes(bot.intent));
  // "Yes, book again" is a new confirmation: emailed again once a day has passed.
  const emailWindow = bot.intent === "visit_again" || bot.intent === "call_again" ? CONFIRM_AGAIN_H : EMAIL_WINDOW_H;
  // "Yes" after a visit, or after being not interested, is news for the team even if they were emailed this week:
  // only the same tap within a day is ignored.
  const isGo = bot.intent === "go_visit" || bot.intent === "go_call";
  // needsTeam first: claimEmail() marks the customer as emailed, so it must not run for ordinary messages.
  const maySend = needsTeam && (isGo
    ? !emailedWithin((noteTitles || []).filter((t) => t.endsWith(`| ${bot.intent}`)), Date.now(), CONFIRM_AGAIN_H)
    : !emailedWithin(noteTitles, Date.now(), emailWindow) && claimEmail(fromPhone, Date.now(), emailWindow));
  if (maySend) {
    if (leadId) await addNoteToZohoLead(leadId, emailNoteTitle(bot.intent), `Team emailed: ${bot.summary}`).catch(() => false);
    await sendTeamLeadAlert({
      name: lead?.Full_Name || profileName,
      phone: fromPhone,
      city: lead?.City,
      pincode: lead?.Zip_Code,
      address: lead?.Street,
      message: text,
      source: `WhatsApp – ${bot.summary}`,
      leadId,
      isNewLead,
    });
    // Same request by email to the lead inboxes (LEAD_EMAIL_TO: sales@ + team Gmail).
    const loc = msg.type === "location" ? msg.location : null;
    await sendLeadEmail({
      shortSource: "WhatsApp",
      firstSource: lead?.Lead_Source && !/whatsapp/i.test(lead.Lead_Source) ? String(lead.Lead_Source) : undefined,
      ...(botFailed
        ? { what: "messaged us (our auto-reply did not work)" }
        : whatsappTask(bot.intent)),
      name: lead?.Full_Name || profileName,
      phone: fromPhone,
      pincode: lead?.Zip_Code || text.match(/\b2\d{5}\b/)?.[0],
      address: bot.intent === "area" ? text.slice(0, 80) : lead?.Street || undefined,
      // Only what they typed themselves (not button names), and not the area twice.
      message: msg.type === "text" && bot.intent !== "area" ? text.slice(0, 300) : undefined,
      mapUrl: loc ? `https://maps.google.com/?q=${loc.latitude},${loc.longitude}` : undefined,
      submittedAt: nowStr,
      leadId: leadId || undefined,
    });
  }
}

/**
 * Meta Webhook Receiver (POST)
 * Receives delivery receipts (sent, delivered, read, failed) and incoming customer messages/button taps.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!hasValidSignature(rawBody, request.headers.get("x-hub-signature-256"))) {
    console.warn("[Webhook] Rejected request with invalid X-Hub-Signature-256");
    return new NextResponse("INVALID_SIGNATURE", { status: 401 });
  }

  let body: any;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return new NextResponse("BAD_REQUEST", { status: 400 });
  }

  if (body?.object !== "whatsapp_business_account") {
    return new NextResponse("NOT_FOUND", { status: 404 });
  }

  const team = teamWhatsappNumber();
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value;
      if (!value) continue;

      // Meta's own notices: a template was paused or rejected, or the number / account was restricted.
      const notice = `${change.field || ""} ${value.event || value.new_category || value.current_limit || ""}`;
      if (/template_status_update (PAUSED|DISABLED|REJECTED)|account_update .*(RESTRICT|VIOLATION|DISABLED|BAN)|account_alerts|phone_number_quality_update .*(DOWNGRADE|FLAGGED)/i.test(notice)) {
        await techAlert(`meta-${change.field}-${value.message_template_name || ""}`, `Meta notice: ${change.field} ${value.message_template_name || ""} ${value.event || ""}`.trim(), "Open WhatsApp Manager and read the notice.", JSON.stringify(value).slice(0, 400)).catch(() => false);
      }

      for (const msg of value.messages || []) {
        if (alreadySeen(msg.id)) {
          console.log(`[Webhook] Duplicate delivery of message ${msg.id} ignored`);
          continue;
        }
        try {
          // Everything the bot sends back is saved for the team inbox (src/lib/outbox.ts).
          const handle = () => handleIncomingMessage(msg, value.contacts || []);
          if (toWhatsappNumber(msg.from) === team) await handle();
          else await withOutbox(String(msg.from || ""), null, handle);
        } catch (err) {
          console.error("[Webhook] Error handling message:", err);
          await techAlert("webhook", "A WhatsApp message from a customer could not be processed", "Please check the chat in the WhatsApp inbox on the dashboard.", String((err as any)?.message || err)).catch(() => false);
        }
      }

      for (const status of value.statuses || []) {
        // A Meta campaign message (not sent by our code): its result is saved on the customer in Zoho.
        if (isCampaignStatus(status) && status.recipient_id !== team && !alreadySeen(`campaign:${status.id}:${status.status}`)) {
          await saveCampaignStatus(status).catch((err) => console.error("[Campaign] status not saved:", err));
        }
        if (status.status === "failed") {
          const e = status.errors?.[0];
          const toTeam = status.recipient_id === team;
          console.error(
            `[Delivery FAILED] Message ${status.id} to +${status.recipient_id}${toTeam ? " (TEAM ALERT)" : ""}: ${e?.code} ${e?.title || ""} ${e?.error_data?.details || ""}` +
              (toTeam && e?.code === 131047
                ? " → The team phone must send any WhatsApp message to the Kailash Solar business number at least once every 24 hours to receive free-form alerts."
                : "")
          );
          const problem = toTeam ? null : whatsappProblem(typeof e?.code === "number" ? e.code : Number(e?.code) || undefined);
          if (problem) await techAlert(problem.key, problem.problem, problem.todo, `${e?.code} ${e?.title || ""} ${e?.error_data?.details || ""}`).catch(() => false);
          // One of our follow-ups was not delivered (not charged): noted for a new try; a blocked paid one gets the backup.
          const followUp = String(status.biz_opaque_callback_data || "");
          if (/^(paid|free|backup)\|/.test(followUp) && !alreadySeen(`followup-failed:${status.id}`)) {
            await handleNotDelivered(followUp, `${e?.code || ""} ${e?.title || ""}`).catch((err) => console.error("[Follow-up not delivered]", err));
          }
          // Meta accepted the main website confirmation but didn't deliver it (e.g. marketing limits): send the backup once.
          const confirmName = failedConfirmationName(status);
          if (confirmName !== null && !alreadySeen(`confirm-backup:${status.id}`)) {
            const backup = await sendLeadConfirmationBackup(String(status.recipient_id), confirmName);
            console.log(`[Confirmation backup] +${status.recipient_id}: ${backup.ok ? "sent" : `failed (${backup.error})`}`);
          }
        } else {
          console.log(`[Delivery Status] Message ID: ${status.id} | Status: ${status.status} | Recipient: +${status.recipient_id}`);
        }
      }
    }
  }

  // Always acknowledge so Meta doesn't retry (retries would cause duplicate alerts).
  return new NextResponse("EVENT_RECEIVED", { status: 200 });
}
