/**
 * Zoho CRM v6 API Client for Kailash Solar
 * Automatically handles OAuth2 refresh token exchange and in-memory caching.
 */
import { readEnv } from "@/lib/env";
import { techAlert } from "@/lib/tech-alert";

let cachedToken: { token: string; expiresAt: number } | null = null;

function zohoDc(): string {
  return readEnv("ZOHO_DC", "in").toLowerCase();
}

export function hasZohoCredentials(): boolean {
  return Boolean(readEnv("ZOHO_CLIENT_ID") && readEnv("ZOHO_CLIENT_SECRET") && readEnv("ZOHO_REFRESH_TOKEN"));
}

export async function getZohoAccessToken(): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) {
    return cachedToken.token;
  }

  const clientId = readEnv("ZOHO_CLIENT_ID");
  const clientSecret = readEnv("ZOHO_CLIENT_SECRET");
  const refreshToken = readEnv("ZOHO_REFRESH_TOKEN");

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Zoho credentials missing in environment variables.");
  }

  const tokenUrl = `https://accounts.zoho.${zohoDc()}/oauth/v2/token`;
  const params = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
  });

  const res = await fetch(`${tokenUrl}?${params.toString()}`, { method: "POST", cache: "no-store" });
  const data = await res.json();

  if (!data.access_token) {
    throw new Error(`Failed to refresh Zoho token: ${JSON.stringify(data)}`);
  }

  cachedToken = {
    token: data.access_token,
    expiresAt: now + (data.expires_in || 3600) * 1000,
  };

  return cachedToken.token;
}

/**
 * Authenticated call to the Zoho CRM v6 API. Returns parsed JSON, or {} for empty (204) responses.
 * Short problems are tried up to three times; if Zoho still does not work, the owner gets a technical email.
 */
async function zohoRequest(path: string, init: RequestInit = {}): Promise<any> {
  const reading = !init.method || init.method === "GET";
  for (let attempt = 1; ; attempt++) {
    try {
      return await zohoOnce(path, init);
    } catch (err: any) {
      const status = Number(String(err?.message || "").match(/failed \((\d+)\)/)?.[1] || 0);
      if (status === 401) cachedToken = null; // the saved login ran out early: get a new one
      // Busy or down. A write without any answer (status 0) is not repeated: it may have been saved.
      const again = status === 401 || status === 429 || status >= 500 || (status === 0 && (reading || /token/i.test(String(err?.message))));
      if (again && attempt < 3) {
        await new Promise((r) => setTimeout(r, attempt * 1000));
        continue;
      }
      if (again || status === 0) {
        await techAlert("zoho-down", "Zoho is not answering, also after 3 tries", "Open crm.zoho.in and check that it works and the plan is active. New leads still reach you by email.", String(err?.message || err)).catch(() => false);
      }
      throw err;
    }
  }
}

async function zohoOnce(path: string, init: RequestInit): Promise<any> {
  const token = await getZohoAccessToken();
  const res = await fetch(`https://www.zohoapis.${zohoDc()}/crm/v6/${path}`, {
    ...init,
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
    cache: "no-store",
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(`Zoho ${init.method || "GET"} ${path.split("?")[0]} failed (${res.status}): ${text.slice(0, 300)}`);
  }
  return data;
}

export function zohoTagNames(lead: any): string[] {
  return (lead?.Tag || []).map((t: any) => (typeof t === "string" ? t : t?.name)).filter(Boolean);
}

/**
 * Our Zoho edition can't save tags through the API ("your edition doesn't support this feature"),
 * so every add_tags call fails. Each place that adds a tag also writes a Zoho note, so the tag a
 * lead *should* have is rebuilt from its note titles here.
 */
export function tagsFromNoteTitles(titles: string[]): string[] {
  const tags = new Set<string>();
  for (const raw of titles) {
    const t = (raw || "").trim();
    const reminder = t.match(/^(Team Reminder: (?:New|Day 4|Day 10|Website))\b/i);
    if (reminder) tags.add(reminder[1]);
    else if (/^WhatsApp: Opted out/i.test(t)) tags.add("Opted Out");
    else if (/^WhatsApp: "/i.test(t)) {
      tags.add("Hot Lead - Interested");
      tags.add("Replied");
    } else if (/^Website Site Visit Booked/i.test(t)) {
      tags.add("Site Visit Booked");
      tags.add("Website Lead");
      tags.add("Hot Lead - Interested");
    } else if (/^Website Lead:/i.test(t)) {
      tags.add("Website Lead");
      tags.add("Hot Lead - Interested");
    } else if (/^Website Visit from WhatsApp/i.test(t)) tags.add("Visited Website");
  }
  return Array.from(tags);
}

/** Real Zoho tags plus the tags rebuilt from the lead's note titles. */
export function effectiveTagNames(lead: any, noteTitles: string[] = []): string[] {
  return Array.from(new Set(zohoTagNames(lead).concat(tagsFromNoteTitles(noteTitles))));
}

/** Note titles of one lead (newest first). Empty on error. */
export async function fetchLeadNoteTitles(leadId: string): Promise<string[]> {
  try {
    const data = await zohoRequest(`Leads/${leadId}/Notes?fields=Note_Title&per_page=200`);
    return (data?.data || []).map((n: any) => String(n.Note_Title || ""));
  } catch (err) {
    console.error("[Zoho Lead Notes Error]", err);
    return [];
  }
}

const RECENT_FIELDS = "Phone,Mobile,Full_Name,Last_Name,City,Zip_Code,Street,Lead_Source,Lead_Status,Rating,Tag,Created_Time";

export async function findZohoLeadByPhone(phone: string): Promise<any | null> {
  try {
    // Normalize phone number (last 10 digits)
    const cleanPhone = phone.replace(/\D/g, "").slice(-10);
    if (cleanPhone.length !== 10) return null;
    const data = await zohoRequest(`Leads/search?phone=${cleanPhone}`);
    const matches: any[] = data?.data || [];
    // Prefer an exact last-10-digit match over a partial one
    const found = matches.find((l) => (l.Phone || l.Mobile || "").replace(/\D/g, "").endsWith(cleanPhone)) || matches[0];
    if (found) return found;
    // Zoho's search needs a few minutes to see a brand-new lead. Someone who fills the website form and taps
    // a WhatsApp button a minute later would otherwise be saved (and emailed) twice, so check the newest leads too.
    const recent = await zohoRequest(
      `Leads?fields=${RECENT_FIELDS}&per_page=100&sort_by=Created_Time&sort_order=desc`
    ).catch(() => null);
    const rows: any[] = recent?.data || [];
    return rows.find((l) => [l.Phone, l.Mobile].some((v) => String(v || "").replace(/\D/g, "").endsWith(cleanPhone))) || null;
  } catch (err) {
    console.error("[Zoho Search Error]", err);
    return null;
  }
}

/** Every lead with this phone number: the same person is sometimes saved twice (website + WhatsApp). */
export async function findZohoLeadsByPhone(phone: string): Promise<any[]> {
  const last10 = phone.replace(/\D/g, "").slice(-10);
  if (last10.length !== 10) return [];
  const data = await zohoRequest(`Leads/search?phone=${last10}`);
  return (data?.data || []).filter((l: any) => [l.Phone, l.Mobile].some((p) => String(p || "").replace(/\D/g, "").endsWith(last10)));
}

/** One lead by its Zoho ID, or null. */
export async function getZohoLead(leadId: string): Promise<any | null> {
  try {
    const data = await zohoRequest(`Leads/${leadId}?fields=Phone,Mobile,Lead_Status,Full_Name`);
    return data?.data?.[0] || null;
  } catch (err) {
    console.error("[Zoho Get Lead Error]", err);
    return null;
  }
}

/**
 * Creates a Lead and returns its Zoho ID (throws if Zoho rejects it). Never saves one phone number twice (owner,
 * 24 Dec 2026): see createZohoLeadOnce.
 */
export async function createZohoLead(fields: Record<string, any>): Promise<string> {
  return (await createZohoLeadOnce(fields)).id;
}

const last10 = (v: unknown) => String(v || "").replace(/\D/g, "").slice(-10);
const creating = new Map<string, Promise<{ id: string; created: boolean }>>();

/** Leads with this phone among the newest ones (the newest list is up to date at once; Zoho's search is minutes late). */
async function newestWithPhone(phone: string): Promise<any[]> {
  const data = await zohoRequest(`Leads?fields=Phone,Mobile,Created_Time&per_page=100&sort_by=Created_Time&sort_order=desc`);
  return (data?.data || []).filter((l: any) => [l.Phone, l.Mobile].some((v) => last10(v) === phone));
}

/** The record that stays when the same phone was saved twice at the same moment: the older one (then the lower ID). */
const firstOf = (leads: any[]) =>
  [...leads].sort((a, b) => Date.parse(a.Created_Time) - Date.parse(b.Created_Time) || (BigInt(a.id) < BigInt(b.id) ? -1 : 1))[0];

/**
 * Creates a lead unless this phone is already saved. Two messages of one customer a second apart (the "JK" case of
 * 22 Dec 2026) are handled at the same moment: on one server the second waits for the first; on two servers both
 * check again right after saving, and the newer record is removed (or, if Zoho refuses, closed as a duplicate), so
 * only one stays. created = false: an existing lead's ID was returned.
 */
export async function createZohoLeadOnce(fields: Record<string, any>): Promise<{ id: string; created: boolean }> {
  const phone = last10(fields.Phone || fields.Mobile);
  if (phone.length !== 10) return { id: await insertLead(fields), created: true };
  const running = creating.get(phone);
  if (running) return { id: (await running).id, created: false };
  const work = (async () => {
    const before = await newestWithPhone(phone).catch(() => []);
    if (before.length) return { id: String(firstOf(before).id), created: false };
    const id = await insertLead(fields);
    const after = await newestWithPhone(phone).catch(() => []);
    const keep = after.length > 1 ? String(firstOf(after).id) : id;
    if (keep === id) return { id, created: true };
    // Another server saved the same person a moment earlier: ours goes.
    const removed = await zohoRequest(`Leads?ids=${id}`, { method: "DELETE" }).then((d) => d?.data?.[0]?.code === "SUCCESS").catch(() => false);
    if (!removed) {
      await updateZohoLead(id, { Lead_Status: "Junk / Fake" });
      await addNoteToZohoLead(id, "Duplicate", `Same phone as lead ${keep}, saved at the same moment. Use that lead.`);
    }
    console.log(`[Zoho] same phone saved twice at once: kept ${keep}, ${removed ? "removed" : "closed"} ${id}`);
    return { id: keep, created: false };
  })();
  creating.set(phone, work);
  try {
    return await work;
  } finally {
    creating.delete(phone);
  }
}

async function insertLead(fields: Record<string, any>): Promise<string> {
  const data = await zohoRequest("Leads", {
    method: "POST",
    body: JSON.stringify({ data: [fields] }),
  });
  const row = data?.data?.[0];
  if (row?.code !== "SUCCESS" || !row?.details?.id) {
    throw new Error(`Zoho lead create failed: ${JSON.stringify(row)}`);
  }
  return row.details.id;
}

export async function updateZohoLead(leadId: string, fields: Record<string, any>): Promise<boolean> {
  try {
    const data = await zohoRequest(`Leads/${leadId}`, {
      method: "PUT",
      body: JSON.stringify({ data: [fields] }),
    });
    return data?.data?.[0]?.code === "SUCCESS";
  } catch (err) {
    console.error("[Zoho Update Lead Error]", err);
    return false;
  }
}

export async function addNoteToZohoLead(leadId: string, title: string, content: string): Promise<boolean> {
  try {
    const data = await zohoRequest(`Leads/${leadId}/Notes`, {
      method: "POST",
      body: JSON.stringify({ data: [{ Note_Title: title, Note_Content: content }] }),
    });
    return data?.data?.[0]?.code === "SUCCESS";
  } catch (err) {
    console.error("[Zoho Add Note Error]", err);
    return false;
  }
}

/** Adds one or more tags to a lead. Zoho v6 requires tags in the JSON body (the old `tag_names` query param is ignored). */
export async function addTagsToZohoLead(leadId: string, tagNames: string[]): Promise<boolean> {
  if (!tagNames.length) return true;
  try {
    const data = await zohoRequest(`Leads/${leadId}/actions/add_tags`, {
      method: "POST",
      body: JSON.stringify({ tags: tagNames.map((name) => ({ name })) }),
    });
    return data?.data?.[0]?.code === "SUCCESS";
  } catch (err) {
    console.error("[Zoho Add Tag Error]", err);
    return false;
  }
}

/** One page of 200 leads, newest first (Zoho allows 10 pages this way). */
export async function fetchZohoLeadsPage(fields: string[], page: number): Promise<{ leads: any[]; more: boolean }> {
  const data = await zohoRequest(`Leads?fields=${fields.join(",")}&per_page=200&sort_by=Created_Time&sort_order=desc&page=${page}`);
  return { leads: data?.data || [], more: Boolean(data?.info?.more_records) && page < 10 };
}

/** Fetches every lead (all pages), newest first, with the requested fields. */
export async function fetchAllZohoLeads(fields: string[]): Promise<any[]> {
  const leads: any[] = [];
  let page = 1;
  let pageToken: string | undefined;
  for (let guard = 0; guard < 100; guard++) {
    const cursor = pageToken ? `page_token=${encodeURIComponent(pageToken)}` : `page=${page}`;
    const data = await zohoRequest(`Leads?fields=${fields.join(",")}&per_page=200&sort_by=Created_Time&sort_order=desc&${cursor}`);
    leads.push(...(data?.data || []));
    if (!data?.info?.more_records) break;
    pageToken = data.info.next_page_token;
    page++;
  }
  return leads;
}

/** Fetches lead notes created on or after `since`, newest first. */
export type FullNote = { leadId: string; leadName: string; title: string; content: string; at: number };

/** Lead notes created since `since`, with their text (team inbox). Newest first. */
export async function fetchRecentNotesFull(since: Date, maxPages = 10): Promise<FullNote[]> {
  const out: FullNote[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const data = await zohoRequest(
      `Notes?fields=Note_Title,Note_Content,Parent_Id,Created_Time&per_page=200&page=${page}&sort_by=Created_Time&sort_order=desc`
    );
    let older = false;
    for (const n of data?.data || []) {
      const at = new Date(n.Created_Time).getTime();
      if (at < since.getTime()) {
        older = true;
        break;
      }
      if (n.Parent_Id?.id) {
        out.push({ leadId: n.Parent_Id.id, leadName: n.Parent_Id.name || "", title: n.Note_Title || "", content: n.Note_Content || "", at });
      }
    }
    if (older || !data?.info?.more_records) break;
  }
  return out;
}

/** Every note of one lead, with text, oldest first (team inbox chat view). */
export async function fetchLeadNotesFull(leadId: string): Promise<FullNote[]> {
  const data = await zohoRequest(`Leads/${leadId}/Notes?fields=Note_Title,Note_Content,Created_Time&per_page=200`);
  return (data?.data || [])
    .map((n: any) => ({ leadId, leadName: "", title: n.Note_Title || "", content: n.Note_Content || "", at: new Date(n.Created_Time).getTime() }))
    .sort((a: FullNote, b: FullNote) => a.at - b.at);
}

export async function fetchRecentLeadNotes(since: Date): Promise<Array<{ leadId: string; title: string; createdTime: string }>> {
  const notes: Array<{ leadId: string; title: string; createdTime: string }> = [];
  for (let page = 1; page <= 50; page++) {
    const data = await zohoRequest(
      `Notes?fields=Note_Title,Parent_Id,Created_Time&per_page=200&page=${page}&sort_by=Created_Time&sort_order=desc`
    );
    const rows: any[] = data?.data || [];
    let reachedOlder = false;
    for (const n of rows) {
      if (new Date(n.Created_Time).getTime() < since.getTime()) {
        reachedOlder = true;
        break;
      }
      const leadId = n.Parent_Id?.id;
      if (leadId) notes.push({ leadId, title: n.Note_Title || "", createdTime: n.Created_Time });
    }
    if (reachedOlder || !data?.info?.more_records) break;
  }
  return notes;
}
