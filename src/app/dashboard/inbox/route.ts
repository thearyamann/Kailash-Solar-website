import { NextRequest, NextResponse } from "next/server";
import { addNoteToZohoLead, fetchLeadNotesFull, fetchRecentNotesFull, getZohoLead, hasZohoCredentials } from "@/lib/zoho";
import { readEnv } from "@/lib/env";
import { sendWhatsappText } from "@/lib/whatsapp";
import { renderChat, renderList, summarize, TEAM_REPLY_TITLE, toLine } from "@/lib/inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Team WhatsApp inbox for the bot number: GET /dashboard/inbox (all chats), ?lead=<Zoho id> (one chat),
 * POST sends a free-form reply (only inside WhatsApp's 24-hour window). Same login as /dashboard
 * (any username, password = DASHBOARD_PASSWORD). The reply is saved in Zoho as a team note, which also
 * keeps the automatic follow-ups quiet for this customer.
 */

function authorized(req: NextRequest, password: string): boolean {
  const h = req.headers.get("authorization") || "";
  if (!h.startsWith("Basic ")) return false;
  try {
    const decoded = Buffer.from(h.slice(6), "base64").toString("utf8");
    return decoded.slice(decoded.indexOf(":") + 1) === password;
  } catch {
    return false;
  }
}

function gate(req: NextRequest): NextResponse | null {
  const password = readEnv("DASHBOARD_PASSWORD");
  if (!password) return new NextResponse("Not found", { status: 404 });
  if (!authorized(req, password)) {
    return new NextResponse("Login required", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="Kailash Solar dashboard", charset="UTF-8"' },
    });
  }
  if (!hasZohoCredentials()) return new NextResponse("Zoho not configured", { status: 503 });
  return null;
}

const html = (body: string) =>
  new NextResponse(body, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });

async function chatPage(leadId: string, status?: { ok: boolean; text: string }) {
  const [lead, notes] = await Promise.all([getZohoLead(leadId), fetchLeadNotesFull(leadId)]);
  if (!lead) return new NextResponse("Chat not found", { status: 404 });
  const lines = notes.map(toLine).filter((l): l is NonNullable<typeof l> => Boolean(l));
  const lastCustomerAt = Math.max(0, ...lines.filter((l) => l.who === "customer").map((l) => l.at));
  return html(
    renderChat({ leadId, name: lead.Full_Name || "Customer", phone: String(lead.Phone || lead.Mobile || ""), lines, lastCustomerAt, status })
  );
}

export async function GET(req: NextRequest) {
  const blocked = gate(req);
  if (blocked) return blocked;
  const url = new URL(req.url);
  const leadId = url.searchParams.get("lead");
  if (leadId && /^\d+$/.test(leadId)) {
    const sent = url.searchParams.get("sent");
    const error = url.searchParams.get("error");
    return chatPage(leadId, sent ? { ok: true, text: "Message sent." } : error ? { ok: false, text: `Not sent: ${error}` } : undefined);
  }
  const notes = await fetchRecentNotesFull(new Date(Date.now() - 7 * 24 * 3600_000));
  return html(renderList(summarize(notes)));
}

export async function POST(req: NextRequest) {
  const blocked = gate(req);
  if (blocked) return blocked;
  // Only our own form may post here.
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(req.url).host) return new NextResponse("Forbidden", { status: 403 });

  const form = await req.formData();
  const leadId = String(form.get("lead") || "");
  const text = String(form.get("text") || "").trim().slice(0, 4000);
  if (!/^\d+$/.test(leadId)) return new NextResponse("Bad request", { status: 400 });
  const back = (q: string) => NextResponse.redirect(new URL(`/dashboard/inbox?lead=${leadId}&${q}`, req.url), 303);
  if (!text) return back("error=" + encodeURIComponent("the message is empty"));

  const [lead, notes] = await Promise.all([getZohoLead(leadId), fetchLeadNotesFull(leadId)]);
  const phone = String(lead?.Phone || lead?.Mobile || "");
  if (!phone) return back("error=" + encodeURIComponent("no phone number on this lead"));
  const lastCustomerAt = Math.max(0, ...notes.map(toLine).filter((l) => l?.who === "customer").map((l) => l!.at));
  if (Date.now() - lastCustomerAt > 24 * 3600_000) {
    return back("error=" + encodeURIComponent("the 24-hour reply window is closed"));
  }

  const result = await sendWhatsappText(phone, text);
  if (!result.ok) return back("error=" + encodeURIComponent(result.error || "WhatsApp refused the message"));
  await addNoteToZohoLead(leadId, TEAM_REPLY_TITLE(new Date().toISOString()), `Team reply: ${text}`);
  console.log(`[Inbox] team reply sent to lead ${leadId}`);
  return back("sent=1");
}
