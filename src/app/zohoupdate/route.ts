import { NextRequest, NextResponse } from "next/server";
import { addNoteToZohoLead, fetchAllZohoLeads, fetchLeadNotesFull, getZohoLead, hasZohoCredentials, updateZohoLead } from "@/lib/zoho";
import { messageAfterTap, teamUpdateTitle } from "@/lib/engage";
import { istNowString, readEnv } from "@/lib/env";
import { ALL_STATUSES, renderUpdatePage, UPDATE_FIELDS } from "@/lib/zoho-update";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Team page: GET /zohoupdate shows the customers, POST { id, status } saves one Zoho status.
 * It shows names and phone numbers, so it always needs the login (any username). The password is
 * ZOHO_UPDATE_PASSWORD if the owner sets one for the team, and DASHBOARD_PASSWORD also works.
 */
function gate(req: NextRequest): NextResponse | null {
  const passwords = [readEnv("ZOHO_UPDATE_PASSWORD"), readEnv("DASHBOARD_PASSWORD")].filter(Boolean);
  if (!passwords.length) return new NextResponse("Not found", { status: 404 });
  const h = req.headers.get("authorization") || "";
  const decoded = h.startsWith("Basic ") ? Buffer.from(h.slice(6), "base64").toString("utf8") : "";
  if (!decoded.includes(":") || !passwords.includes(decoded.slice(decoded.indexOf(":") + 1))) {
    return new NextResponse("Login required", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="Kailash Solar team", charset="UTF-8"' },
    });
  }
  if (!hasZohoCredentials()) return new NextResponse("Zoho not configured", { status: 503 });
  return null;
}

export async function GET(req: NextRequest) {
  const blocked = gate(req);
  if (blocked) return blocked;
  return new NextResponse(renderUpdatePage(await fetchAllZohoLeads(UPDATE_FIELDS)), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      "X-Frame-Options": "DENY",
    },
  });
}

export async function POST(req: NextRequest) {
  const blocked = gate(req);
  if (blocked) return blocked;
  // Only our own page may save.
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== (req.headers.get("host") || new URL(req.url).host)) return new NextResponse("Forbidden", { status: 403 });

  const body = await req.json().catch(() => null);
  const id = String(body?.id || "");
  const status = String(body?.status || "");
  if (!/^\d+$/.test(id) || !ALL_STATUSES.includes(status)) return new NextResponse("Bad request", { status: 400 });

  const lead = await getZohoLead(id);
  if (!lead) return new NextResponse("Not found", { status: 404 });
  if (!(await updateZohoLead(id, { Lead_Status: status }))) return new NextResponse("Zoho did not save it", { status: 502 });
  const noted = await addNoteToZohoLead(id, teamUpdateTitle(status), `Changed from "${lead.Lead_Status || "-"}" to "${status}" on the team page (${istNowString()}).`);
  // That note starts the WhatsApp messages. Tell the team whether this customer can get one for free now.
  const notes = noted ? await fetchLeadNotesFull(id).catch(() => []) : [];
  return NextResponse.json({ ok: true, message: messageAfterTap(notes, status) });
}
