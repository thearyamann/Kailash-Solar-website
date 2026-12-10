import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { isTemplateApproved, sendWhatsappTemplate } from "@/lib/whatsapp";
import { toWhatsappNumber } from "@/lib/env";

/**
 * TEMPORARY one-off sender (10 Dec 2026): sends the approved referral template `kailash_referral_3000`
 * (₹3,000 referral offer) to installed customers. Remove this route after the send.
 *
 * POST { recipients: [{ phone, name }] } with header `x-send-key`. Only the SHA-256 of the key is stored here.
 * Sends only this one template, at most 100 recipients per call, each phone once.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TEMPLATE = "kailash_referral_3000";
const KEY_SHA256 = "e6f0fd9857078cc2f34c08bdb641f3f49869a5139af52e85bbadc8e497e8a4a3";

function keyOk(key: string | null): boolean {
  if (!key) return false;
  const a = Buffer.from(crypto.createHash("sha256").update(key).digest("hex"));
  const b = Buffer.from(KEY_SHA256);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!keyOk(request.headers.get("x-send-key"))) return new NextResponse("Unauthorized", { status: 401 });

  const body = await request.json().catch(() => ({}));
  const list: Array<{ phone?: string; name?: string }> = Array.isArray(body?.recipients) ? body.recipients : [];
  if (!list.length || list.length > 100) return NextResponse.json({ error: "1–100 recipients" }, { status: 400 });
  if (!(await isTemplateApproved(TEMPLATE))) return NextResponse.json({ error: `${TEMPLATE} is not approved yet` }, { status: 409 });

  const seen = new Set<string>();
  const results: Array<{ phone: string; ok: boolean; error?: string }> = [];
  for (const r of list) {
    const phone = toWhatsappNumber(r.phone);
    if (!phone || seen.has(phone)) {
      results.push({ phone: String(r.phone || ""), ok: false, error: phone ? "duplicate" : "invalid phone" });
      continue;
    }
    seen.add(phone);
    const name = String(r.name || "").replace(/[\n\t]+/g, " ").trim().slice(0, 30) || "Customer";
    const sent = await sendWhatsappTemplate(phone, TEMPLATE, "en", [
      { type: "body", parameters: [{ type: "text", text: name }] },
    ]);
    results.push({ phone, ok: sent.ok, error: sent.error });
  }

  const sentCount = results.filter((r) => r.ok).length;
  console.log(`[send-referral] sent ${sentCount}/${results.length}`);
  return NextResponse.json({ sent: sentCount, total: results.length, results });
}
