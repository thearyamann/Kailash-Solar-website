import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { addNoteToZohoLead, fetchZohoLeadsPage, fetchLeadNotesFull, fetchRecentLeadNotes, findZohoLeadsByPhone, getZohoLead, hasZohoCredentials, updateZohoLead } from "@/lib/zoho";
import { deliveryState, lastInboundAt, messageAfterTap, paidKindFor, teamUpdateTitle } from "@/lib/engage";
import { istNowString, readEnv, toWhatsappNumber } from "@/lib/env";
import { sendRightAfterTap } from "@/lib/status-send";
import { paidReady } from "@/lib/whatsapp-bot";
import { LEAD_STATUS } from "@/lib/lead-status";
import { ALL_STATUSES, COMMENT_TITLE, commentTitle, MANIFEST, mayMove, renderLoginPage, renderUpdatePage, toRow, UPDATE_FIELDS } from "@/lib/zoho-update";
import { campaignStateFromTitles } from "@/lib/campaign-status";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Team page: GET /zohoupdate shows the customers, POST { id, status } saves one Zoho status.
 * It shows names and phone numbers, so it always needs the login. The password is ZOHO_UPDATE_PASSWORD if the
 * owner sets one for the team, and DASHBOARD_PASSWORD also works. The login page posts the password as a form;
 * a signed cookie then keeps the phone logged in for 30 days (changing the password logs everyone out).
 */
const paidReadyFor = async (status: string) => {
  const kind = paidKindFor(status);
  return Boolean(kind && (await paidReady(kind)));
};
const STATUS_WITH_MESSAGE = ALL_STATUSES.filter((s) => paidKindFor(s));
const COOKIE = "ks_team";
// Who uses this phone (owner, 24 Dec 2026): written into every status change and comment, so the daily report says who did it.
const NAME_COOKIE = "ks_name";
const cleanName = (v: unknown) => String(v || "").replace(/[^A-Za-z\u0900-\u097F .'-]/g, " ").replace(/\s+/g, " ").trim().slice(0, 30);
const nameOf = (req: NextRequest) => cleanName(decodeURIComponent(req.cookies.get(NAME_COOKIE)?.value || ""));
const nameCookie = (res: NextResponse, name: string) =>
  res.cookies.set(NAME_COOKIE, encodeURIComponent(name), { httpOnly: true, secure: true, sameSite: "strict", path: "/zohoupdate", maxAge: 365 * 86_400 });
const LOGIN_DAYS = 30;
const passwords = () => [readEnv("ZOHO_UPDATE_PASSWORD"), readEnv("DASHBOARD_PASSWORD")].filter((p): p is string => Boolean(p));

const hmac = (key: string, text: string) => crypto.createHmac("sha256", key).update(text).digest("hex");
const same = (a: string, b: string) => crypto.timingSafeEqual(Buffer.from(hmac("cmp", a)), Buffer.from(hmac("cmp", b)));

function loggedIn(req: NextRequest): boolean {
  const [until, sig] = (req.cookies.get(COOKIE)?.value || "").split(".");
  if (!until || !sig || !(Number(until) > Date.now())) return false;
  return passwords().some((p) => same(sig, hmac(p, `zohoupdate:${until}`)));
}

// Too many wrong passwords from one place: wait (per server instance, on top of the short delay below).
const MAX_WRONG = 10;
const WRONG_WINDOW_MS = 15 * 60_000;
const wrong = new Map<string, number[]>();

const page = (html: string, status = 200) =>
  new NextResponse(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      "X-Frame-Options": "DENY",
    },
  });

async function login(req: NextRequest): Promise<NextResponse> {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const recent = (wrong.get(ip) || []).filter((t) => Date.now() - t < WRONG_WINDOW_MS);
  if (recent.length >= MAX_WRONG) return page(renderLoginPage("Too many wrong tries. Please wait 15 minutes and try again."), 429);
  const form = await req.formData().catch(() => null);
  const typed = String(form?.get("password") || "").trim();
  const name = cleanName(form?.get("name"));
  if (!name) return page(renderLoginPage("Please type your name."), 401);
  if (!typed) return page(renderLoginPage("Please type the password.", name), 401);
  const match = passwords().find((p) => same(typed, p.trim()));
  if (!match) {
    if (wrong.size > 5000) wrong.clear();
    wrong.set(ip, [...(wrong.get(ip) || []).filter((t) => Date.now() - t < WRONG_WINDOW_MS), Date.now()]);
    await new Promise((r) => setTimeout(r, 700));
    return page(renderLoginPage("Wrong password. Please try again.", name), 401);
  }
  wrong.delete(ip);
  const until = Date.now() + LOGIN_DAYS * 86_400_000;
  const res = new NextResponse(null, { status: 303, headers: { Location: "/zohoupdate", "Cache-Control": "no-store" } });
  res.cookies.set(COOKIE, `${until}.${hmac(match, `zohoupdate:${until}`)}`, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/zohoupdate",
    maxAge: LOGIN_DAYS * 86_400,
  });
  nameCookie(res, name);
  return res;
}

export async function GET(req: NextRequest) {
  if (!passwords().length) return new NextResponse("Not found", { status: 404 });
  // For "Add to Home Screen" (no customer data in it, so no login).
  if (new URL(req.url).searchParams.get("manifest")) {
    return NextResponse.json(MANIFEST, { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } });
  }
  // ?sent=1: s = who got the WhatsApp message of their status in the last week (failures are not shown, owner,
  // 17 Dec 2026); c = the latest Meta campaign result of the last 30 days (owner, 24 Dec 2026).
  if (loggedIn(req) && new URL(req.url).searchParams.get("sent")) {
    const weekAgo = Date.now() - 7 * 86_400_000;
    const by = new Map<string, { title: string; at: number }[]>();
    for (const n of await fetchRecentLeadNotes(new Date(Date.now() - 30 * 86_400_000)).catch(() => [])) {
      by.set(n.leadId, [...(by.get(n.leadId) || []), { title: n.title, at: Date.parse(n.createdTime) }]);
    }
    const s: Record<string, string> = {};
    const c: Record<string, string> = {};
    by.forEach((notes, id) => {
      if (deliveryState(notes.filter((n) => n.at >= weekAgo).map((n) => n.title)) === "sent") s[id] = "sent";
      const camp = campaignStateFromTitles(notes);
      if (camp) c[id] = camp;
    });
    return NextResponse.json({ s, c }, { headers: { "Cache-Control": "no-store" } });
  }
  // ?notes=<id>: the team's comments on one customer, newest first.
  const notesOf = new URL(req.url).searchParams.get("notes") || "";
  if (/^\d+$/.test(notesOf)) {
    if (!loggedIn(req)) return new NextResponse("Login required", { status: 401 });
    const notes = await fetchLeadNotesFull(notesOf).catch(() => null);
    if (!notes) return new NextResponse("Zoho did not answer", { status: 502 });
    const comments = notes
      .filter((n) => COMMENT_TITLE.test(n.title))
      .map((n) => ({ at: n.at, t: n.content, by: n.title.split(" | ")[1] || "" }))
      .reverse();
    return NextResponse.json({ comments }, { headers: { "Cache-Control": "no-store" } });
  }
  // The page opens at once and asks for the customers itself, 200 at a time: ?rows=1, ?rows=2 …
  const rows = Number(new URL(req.url).searchParams.get("rows"));
  if (!loggedIn(req)) return rows ? new NextResponse("Login required", { status: 401 }) : page(renderLoginPage(), 401);
  if (!rows) return page(renderUpdatePage(nameOf(req)));
  if (!hasZohoCredentials()) return new NextResponse("Zoho not configured", { status: 503 });
  if (!Number.isInteger(rows) || rows < 1 || rows > 10) return new NextResponse("Bad request", { status: 400 });
  try {
    const { leads, more } = await fetchZohoLeadsPage(UPDATE_FIELDS, rows);
    return NextResponse.json({ rows: leads.map(toRow), more }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[zohoupdate] customers not loaded:", err);
    return new NextResponse("Zoho did not answer", { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  if (!passwords().length) return new NextResponse("Not found", { status: 404 });
  // Only our own page may save.
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== (req.headers.get("host") || new URL(req.url).host)) return new NextResponse("Forbidden", { status: 403 });
  if (/^application\/x-www-form-urlencoded/.test(req.headers.get("content-type") || "")) return login(req);
  if (!loggedIn(req)) return new NextResponse("Login required", { status: 401 });
  if (!hasZohoCredentials()) return new NextResponse("Zoho not configured", { status: 503 });

  const body = await req.json().catch(() => null);
  // { send: id }: the Undo time is over, so the message may go now (the timer is only the backup).
  const send = String(body?.send || "");
  if (/^\d+$/.test(send)) return NextResponse.json({ sent: await sendRightAfterTap(send).catch(() => null) });
  // { name }: a phone that was logged in before names were asked saves its name once.
  if (typeof body?.name === "string") {
    const name = cleanName(body.name);
    if (!name) return new NextResponse("Bad request", { status: 400 });
    const res = NextResponse.json({ ok: true, name });
    nameCookie(res, name);
    return res;
  }
  const by = nameOf(req);
  const id = String(body?.id || "");
  // { id, comment }: what the customer said, saved as a Zoho note. It changes no status and sends no message.
  if (typeof body?.comment === "string") {
    const comment = body.comment.trim().slice(0, 2000);
    if (!/^\d+$/.test(id) || !comment) return new NextResponse("Bad request", { status: 400 });
    const ok = await addNoteToZohoLead(id, commentTitle(by), comment);
    if (!ok) return new NextResponse("Zoho did not save it", { status: 502 });
    return NextResponse.json({ ok: true, at: Date.now() });
  }
  const undo = Boolean(body?.undo);
  let status = String(body?.status || "");
  if (!/^\d+$/.test(id) || (!undo && !ALL_STATUSES.includes(status))) return new NextResponse("Bad request", { status: 400 });

  const lead = await getZohoLead(id);
  if (!lead) return new NextResponse("Not found", { status: 404 });
  const current = String(lead.Lead_Status || LEAD_STATUS.NEW);
  const phone = toWhatsappNumber(lead.Phone || lead.Mobile);

  // The same person saved twice gets the same status everywhere, so the bot and the timer never see an old one.
  const twins = phone ? (await findZohoLeadsByPhone(phone).catch(() => [])).filter((l) => String(l.id) !== id) : [];
  const ids = [id, ...twins.map((l) => String(l.id))];
  if (undo) {
    // Undo puts back what it was before the last tap (only right after it).
    const all = (await Promise.all(ids.map((x) => fetchLeadNotesFull(x).catch(() => [])))).flat();
    const tap = all.filter((n) => /^Team update/.test(n.title) && Date.now() - n.at < 15 * 60_000).sort((a, b) => b.at - a.at)[0];
    status = tap?.content.match(/^Changed from "([^"]+)" to/)?.[1] || "";
    if (!ALL_STATUSES.includes(status)) return NextResponse.json({ status: current }, { status: 409 });
  } else if (current !== status && !mayMove(current, status)) {
    // A step was skipped, or somebody else changed this customer meanwhile: the page shows the real status.
    return NextResponse.json({ status: current }, { status: 409 });
  }
  const saved = await Promise.all(ids.map((x) => updateZohoLead(x, { Lead_Status: status })));
  if (!saved[0]) return new NextResponse("Zoho did not save it", { status: 502 });

  // The messages run on one of them only: the one where the customer last wrote (else the one the team tapped).
  const notes = await Promise.all(ids.map((x) => fetchLeadNotesFull(x).catch(() => [])));
  const wrote = notes.map((n) => lastInboundAt(n) || 0);
  const main = Math.max(...wrote) > 0 ? wrote.indexOf(Math.max(...wrote)) : 0;
  const text = `Changed from "${current}" to "${status}"${by ? ` by ${by}` : ""} on the team page (${istNowString()}).`;
  const title = teamUpdateTitle(status);
  const noted = (await addNoteToZohoLead(ids[main], title, text)) || (await addNoteToZohoLead(ids[main], title, text));
  // Without this note no message would go out, so the team must see that it failed and tap again.
  if (!noted) return new NextResponse("Zoho did not save the note", { status: 502 });

  const all = notes.flat();
  let message: string | null = phone ? messageAfterTap(all, status) : STATUS_WITH_MESSAGE.includes(status) ? "nophone" : null;
  if (message === "paid" && !(await paidReadyFor(status))) message = "waiting";
  return NextResponse.json({ ok: true, message, ids, main: ids[main] });
}
