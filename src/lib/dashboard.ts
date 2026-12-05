import { istDate } from "@/lib/env";
import { LEAD_STATUS } from "@/lib/lead-status";

/** Builds the owner dashboard HTML from Zoho leads (see app/dashboard/route.ts). */
export const DASHBOARD_FIELDS = [
  "Full_Name", "Last_Name", "Lead_Status", "Lead_Source", "Created_Time", "Rating", "Salutation", "Industry",
  "Annual_Revenue", "Zip_Code", "City",
];

const S = LEAD_STATUS;
const STATUS_ORDER: Array<{ name: string; color: string; group: string }> = [
  { name: S.NEW, color: "#2563eb", group: "Open" },
  { name: S.NOT_REACHABLE, color: "#64748b", group: "Open" },
  { name: S.CALL_BACK, color: "#0891b2", group: "Open" },
  { name: S.QUALIFIED, color: "#16a34a", group: "Good" },
  { name: S.VISIT_SCHEDULED, color: "#65a30d", group: "Good" },
  { name: S.VISIT_DONE, color: "#15803d", group: "Good" },
  { name: S.QUOTATION_SENT, color: "#ca8a04", group: "Good" },
  { name: S.WON, color: "#f59e0b", group: "Won" },
  { name: S.NOT_QUALIFIED, color: "#b91c1c", group: "Bad" },
  { name: S.NOT_INTERESTED, color: "#dc2626", group: "Bad" },
  { name: S.JUNK, color: "#7f1d1d", group: "Bad" },
];
const GOOD = new Set<string>([S.QUALIFIED, S.VISIT_SCHEDULED, S.VISIT_DONE, S.QUOTATION_SENT, S.WON]);

const esc = (v: unknown) =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) + "%" : "–");

function sourceGroup(src: string | undefined): string {
  const s = src || "";
  if (s.startsWith("Meta Ads")) return "Meta Ads";
  if (s.startsWith("Google Ads")) return "Google Ads";
  if (s.startsWith("Google Search")) return "Google Search (free)";
  if (/whatsapp/i.test(s)) return "WhatsApp";
  if (/^Website|^Direct|^Facebook\/Instagram|^Other|^Unknown/i.test(s)) return "Website (other)";
  if (/Field Inquiry|Direct Order/i.test(s)) return "Field / Direct";
  return s ? "Other" : "Unknown";
}

function rangeOf(url: URL): { from: string; to: string; label: string; key: string } {
  const today = istDate();
  const back = (d: number) => istDate(new Date(Date.now() - d * 86_400_000));
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    const t = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : today;
    return { from, to: t, label: `${from} → ${t}`, key: "custom" };
  }
  switch (url.searchParams.get("range") || "30d") {
    case "today":
      return { from: today, to: today, label: "Today", key: "today" };
    case "7d":
      return { from: back(6), to: today, label: "Last 7 days", key: "7d" };
    case "month":
      return { from: today.slice(0, 8) + "01", to: today, label: "This month", key: "month" };
    case "all":
      return { from: "2000-01-01", to: today, label: "All time", key: "all" };
    default:
      return { from: back(29), to: today, label: "Last 30 days", key: "30d" };
  }
}

export function renderDashboard(all: any[], url: URL): string {
  const range = rangeOf(url);
  const leads = all.filter((l) => {
    const d = l.Created_Time ? istDate(new Date(l.Created_Time)) : "";
    return d >= range.from && d <= range.to;
  });

  const count = (pred: (l: any) => boolean) => leads.filter(pred).length;
  const total = leads.length;
  const won = leads.filter((l) => l.Lead_Status === S.WON);
  const wonValue = won.reduce((s, l) => s + (Number(l.Annual_Revenue) || 0), 0);
  const good = count((l) => GOOD.has(l.Lead_Status));
  const bad = count((l) => [S.NOT_QUALIFIED, S.NOT_INTERESTED, S.JUNK].includes(l.Lead_Status));
  const open = count((l) => [S.NEW, S.NOT_REACHABLE, S.CALL_BACK].includes(l.Lead_Status));

  const byStatus = STATUS_ORDER.map((s) => ({ ...s, n: count((l) => l.Lead_Status === s.name) }));
  const maxStatus = Math.max(1, ...byStatus.map((s) => s.n));

  const groups = new Map<string, { total: number; good: number; won: number; bad: number; value: number }>();
  for (const l of leads) {
    const g = sourceGroup(l.Lead_Source);
    const row = groups.get(g) || { total: 0, good: 0, won: 0, bad: 0, value: 0 };
    row.total++;
    if (GOOD.has(l.Lead_Status)) row.good++;
    if (l.Lead_Status === S.WON) {
      row.won++;
      row.value += Number(l.Annual_Revenue) || 0;
    }
    if ([S.NOT_QUALIFIED, S.NOT_INTERESTED, S.JUNK].includes(l.Lead_Status)) row.bad++;
    groups.set(g, row);
  }
  const sources = Array.from(groups.entries()).sort((a, b) => b[1].total - a[1].total);

  const tally = (field: string) => {
    const m = new Map<string, number>();
    for (const l of leads) {
      const v = l[field];
      if (v && v !== "-None-") m.set(v, (m.get(v) || 0) + 1);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  };
  const lost = tally("Industry");
  const updates = tally("Salutation");
  const bills = tally("Rating");

  const recent = [...leads]
    .sort((a, b) => (Date.parse(b.Created_Time) || 0) - (Date.parse(a.Created_Time) || 0))
    .slice(0, 40);
  const statusColor = new Map(STATUS_ORDER.map((s) => [s.name, s.color]));

  const btn = (key: string, label: string) =>
    `<a class="chip${range.key === key ? " on" : ""}" href="?range=${key}">${label}</a>`;
  const listRows = (rows: Array<[string, number]>) =>
    rows.length
      ? rows.map(([k, n]) => `<div class="li"><span>${esc(k)}</span><b>${n}</b></div>`).join("")
      : `<div class="muted">Nothing yet</div>`;

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>Kailash Solar – Leads dashboard</title>
<style>
*{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f7f9;color:#0f172a}
.wrap{max-width:1100px;margin:0 auto;padding:16px}h1{font-size:20px;margin:4px 0 2px}h2{font-size:15px;margin:0 0 10px;color:#334155}
.muted{color:#64748b;font-size:13px}.top{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:14px}
.chips{display:flex;flex-wrap:wrap;gap:6px}.chip{padding:6px 12px;border:1px solid #cbd5e1;border-radius:999px;text-decoration:none;color:#0f172a;background:#fff;font-size:13px}
.chip.on{background:#0f172a;color:#fff;border-color:#0f172a}form.custom{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
form.custom input{padding:5px 8px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;font-size:13px}form.custom button{padding:6px 12px;border:0;border-radius:8px;background:#2563eb;color:#fff;font:inherit;font-size:13px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:14px}.kpi b{display:block;font-size:26px;line-height:1.1}.kpi span{font-size:13px;color:#64748b}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px;margin-bottom:12px}
.bar{display:grid;grid-template-columns:150px 1fr 40px;gap:8px;align-items:center;margin:5px 0;font-size:14px}.bar i{display:block;height:12px;border-radius:6px}
.bar .track{background:#f1f5f9;border-radius:6px}.bar b{text-align:right}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:7px 6px;border-bottom:1px solid #eef2f7}th{color:#64748b;font-weight:600;font-size:12px;text-transform:uppercase}
td.n{text-align:right}.li{display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #f1f5f9;font-size:14px}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:middle}.scroll{overflow-x:auto}
</style></head><body><div class="wrap">
<div class="top"><div><h1>Leads dashboard</h1><div class="muted">${esc(range.label)} · from Zoho, live · ${total} leads</div></div>
<div class="chips">${btn("today", "Today")}${btn("7d", "7 days")}${btn("30d", "30 days")}${btn("month", "This month")}${btn("all", "All time")}</div>
<form class="custom" method="get"><input type="date" name="from" value="${range.key === "custom" ? range.from : ""}"> → <input type="date" name="to" value="${range.key === "custom" ? range.to : ""}"><button>Show</button></form></div>

<div class="kpis">
<div class="card kpi"><b>${total}</b><span>Total leads</span></div>
<div class="card kpi"><b style="color:#2563eb">${open}</b><span>Open (to call)</span></div>
<div class="card kpi"><b style="color:#16a34a">${good}</b><span>Interested / qualified (${pct(good, total)})</span></div>
<div class="card kpi"><b style="color:#f59e0b">${won.length}</b><span>Won (${pct(won.length, total)})</span></div>
<div class="card kpi"><b>${inr(wonValue)}</b><span>Won value</span></div>
<div class="card kpi"><b style="color:#dc2626">${bad}</b><span>Not interested / junk (${pct(bad, total)})</span></div>
</div>

<div class="grid">
<div class="card"><h2>Every status</h2>${byStatus
    .map(
      (s) =>
        `<div class="bar"><span><span class="dot" style="background:${s.color}"></span>${esc(s.name)}</span><div class="track"><i style="width:${Math.round((s.n / maxStatus) * 100)}%;background:${s.color}"></i></div><b>${s.n}</b></div>`
    )
    .join("")}</div>
<div class="card scroll"><h2>Where leads came from</h2><table><tr><th>Source</th><th class="n">Leads</th><th class="n">Interested</th><th class="n">Won</th><th class="n">Junk/No</th><th class="n">Won ₹</th></tr>${
    sources
      .map(
        ([g, r]) =>
          `<tr><td>${esc(g)}</td><td class="n">${r.total}</td><td class="n">${r.good} <span class="muted">${pct(r.good, r.total)}</span></td><td class="n">${r.won}</td><td class="n">${r.bad}</td><td class="n">${r.value ? inr(r.value) : "–"}</td></tr>`
      )
      .join("") || `<tr><td colspan="6" class="muted">No leads in this range</td></tr>`
  }</table></div>
</div>

<div class="grid">
<div class="card"><h2>Latest update</h2>${listRows(updates)}</div>
<div class="card"><h2>Why lost</h2>${listRows(lost)}</div>
<div class="card"><h2>Monthly bill</h2>${listRows(bills)}</div>
</div>

<div class="card scroll"><h2>Newest leads in this range</h2><table><tr><th>Date</th><th>Name</th><th>Status</th><th>Latest update</th><th>Came from</th><th>Area</th></tr>${recent
    .map(
      (l) =>
        `<tr><td>${esc(l.Created_Time ? istDate(new Date(l.Created_Time)).slice(5) : "")}</td><td>${esc(l.Full_Name || l.Last_Name)}</td><td><span class="dot" style="background:${statusColor.get(l.Lead_Status) || "#94a3b8"}"></span>${esc(l.Lead_Status || "–")}</td><td>${esc(l.Salutation && l.Salutation !== "-None-" ? l.Salutation : "–")}</td><td>${esc(l.Lead_Source || "–")}</td><td>${esc(l.Zip_Code || l.City || "")}</td></tr>`
    )
    .join("")}</table></div>
<p class="muted">Updates every time you open or refresh this page. The team changes statuses in Zoho; Qualified, Site Visit Done and Won are sent to Meta and Google every evening.</p>
</div></body></html>`;

  return html;
}
