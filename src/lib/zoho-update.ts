import { LEAD_STATUS } from "@/lib/lead-status";

/**
 * Team page (/zohoupdate): tap a customer, tap what happened, and the Zoho status changes. The automatic WhatsApp
 * messages follow that status (src/lib/engage.ts, src/lib/whatsapp-bot.ts). Owner's request, 17 Dec 2026.
 */
export const UPDATE_FIELDS = ["Full_Name", "Phone", "Mobile", "Lead_Status", "Rating", "Created_Time"];

/** What the team can tap, in order (Hindi under each, so nobody has to guess). */
export const CHOICES = [
  { status: LEAD_STATUS.VISIT_DONE, icon: "✅", label: "Visit done", hindi: "विज़िट हो गई" },
  { status: LEAD_STATUS.WON, icon: "🏆", label: "Won", hindi: "सोलर ले लिया" },
  { status: LEAD_STATUS.CALL_BACK, icon: "📞", label: "Call later", hindi: "बाद में कॉल करना है" },
  { status: LEAD_STATUS.NOT_INTERESTED, icon: "❌", label: "Not interested", hindi: "सोलर नहीं चाहिए" },
] as const;

/** Statuses this page may write (Undo can put back any of our statuses). */
export const ALL_STATUSES: string[] = Object.values(LEAD_STATUS);

const TABS = [
  { key: "new", label: "To update", statuses: [LEAD_STATUS.NEW, LEAD_STATUS.NOT_REACHABLE] },
  { key: "later", label: "Call later", statuses: [LEAD_STATUS.CALL_BACK, LEAD_STATUS.QUALIFIED] },
  {
    key: "done",
    label: "Done",
    statuses: [
      LEAD_STATUS.VISIT_SCHEDULED, LEAD_STATUS.VISIT_DONE, LEAD_STATUS.QUOTATION_SENT, LEAD_STATUS.WON,
      LEAD_STATUS.NOT_INTERESTED, LEAD_STATUS.NOT_QUALIFIED, LEAD_STATUS.JUNK,
    ],
  },
];

/** JSON that is safe inside a <script> tag. */
const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

export function renderUpdatePage(all: any[]): string {
  const leads = all.map((l) => ({
    id: String(l.id),
    n: String(l.Full_Name || "Customer"),
    p: String(l.Phone || l.Mobile || "").replace(/\D/g, "").slice(-10),
    s: String(l.Lead_Status || LEAD_STATUS.NEW),
    b: String(l.Rating || ""),
    d: l.Created_Time ? new Date(l.Created_Time).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }) : "",
  }));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex">
<title>Update customers – Kailash Solar</title>
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;background:#EEF3FA;color:#16233B;font-family:Inter,-apple-system,'Segoe UI',Arial,sans-serif;padding-bottom:env(safe-area-inset-bottom)}
button,input{font:inherit;color:inherit}button{cursor:pointer}
header{position:sticky;top:0;z-index:2;background:#EEF3FA;border-bottom:1px solid #D5E0F0}
.in{max-width:560px;margin:0 auto;padding:0 16px}
h1{font-size:22px;margin:0;padding:16px 0 12px;color:#133B76}
input{width:100%;height:48px;border:1px solid #D5E0F0;border-radius:14px;background:#fff;padding:0 16px;font-size:16px;outline:0}
input:focus{border-color:#133B76}
nav{display:flex;gap:8px;padding:12px 0}
nav button{flex:1;height:44px;padding:0 4px;border-radius:14px;border:1px solid #D5E0F0;background:#fff;font-size:14px;font-weight:600}
nav button[aria-pressed=true]{background:#133B76;border-color:#133B76;color:#fff}
nav b{font-weight:600;opacity:.65;margin-left:4px}
main.in{padding-top:14px;padding-bottom:96px}
.c{background:#fff;border:1px solid #D5E0F0;border-radius:18px;margin-bottom:12px;padding:16px}
.nm{font-weight:700;font-size:18px;overflow-wrap:anywhere}
.mt{font-size:15px;color:#5B6B85;margin-top:4px}
.st{display:inline-block;margin-top:10px;font-size:14px;font-weight:600;color:#133B76;background:#E6EEFA;border-radius:8px;padding:4px 10px}
.r{display:flex;gap:10px;margin-top:14px}
.r>*{flex:1;height:50px;border-radius:14px;display:grid;place-items:center;font-weight:700;font-size:16px;text-decoration:none;border:1px solid #133B76}
.r a{color:#133B76;background:#fff}.r button{background:#133B76;color:#fff}
.more{width:100%;height:48px;border-radius:14px;border:1px solid #D5E0F0;background:#fff;font-weight:600;color:#133B76}
.empty{text-align:center;color:#5B6B85;padding:48px 16px}
dialog{border:0;padding:0;margin:auto auto 0;width:100%;max-width:560px;background:#fff;border-radius:22px 22px 0 0;color:inherit}
dialog::backdrop{background:rgba(19,59,118,.35)}
.sh{padding:20px 16px calc(16px + env(safe-area-inset-bottom))}
.sh h2{margin:0;font-size:19px;outline:0}.sh p{margin:4px 0 16px;color:#5B6B85;font-size:14px}
.o{display:flex;align-items:center;gap:14px;width:100%;min-height:60px;padding:8px 14px;margin-bottom:8px;border:1px solid #D5E0F0;border-radius:14px;background:#fff;text-align:left}
.o i{font-style:normal;font-size:22px;width:28px;text-align:center}.o strong{display:block;font-size:16px}.o span{font-size:15px;color:#5B6B85}
.o[aria-current=true]{background:#E6EEFA;border-color:#133B76}.o:active{background:#E6EEFA}
.x{width:100%;height:48px;border:0;background:none;font-weight:600;color:#5B6B85}
#t{position:fixed;left:16px;right:16px;bottom:calc(16px + env(safe-area-inset-bottom));max-width:528px;margin:0 auto;background:#133B76;color:#fff;border-radius:14px;padding:6px 6px 6px 16px;min-height:52px;display:none;align-items:center;justify-content:space-between;gap:12px;font-size:15px;z-index:3}
#t button{height:40px;padding:0 16px;border:0;border-radius:10px;background:#FFC20E;color:#133B76;font-weight:700}
</style></head><body>
<header><div class="in"><h1>Update customers</h1><input id="q" type="search" placeholder="Search name or phone" aria-label="Search name or phone" autocomplete="off"><nav id="n"></nav></div></header>
<main class="in" id="m"></main>
<dialog id="d" aria-labelledby="dn"><div class="sh"><h2 id="dn" tabindex="-1" autofocus></h2><p id="dp"></p><div id="do"></div><button class="x" id="dx">Close</button></div></dialog>
<div id="t" role="status"><span id="tx"></span><button id="tu">Undo</button></div>
<script>
const L=${json(leads)},C=${json(CHOICES)},T=${json(TABS)};
const $=i=>document.getElementById(i),el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const name=s=>(C.find(c=>c.status===s)||{label:s==="New"?"New":s}).label;
let tab="new",max=40,timer;
const inTab=(l,k)=>T.find(t=>t.key===k).statuses.includes(l.s);
function draw(){
  const q=$("q").value.trim().toLowerCase(),d=q.replace(/\\D/g,"");
  $("n").replaceChildren(...T.map(t=>{const b=el("button","",t.label);b.append(el("b","",L.filter(l=>inTab(l,t.key)).length));b.setAttribute("aria-pressed",!q&&tab===t.key);b.onclick=()=>{tab=t.key;max=40;$("q").value="";draw();scrollTo(0,0)};return b}));
  const r=L.filter(l=>q?l.n.toLowerCase().includes(q)||(d.length>2&&l.p.includes(d.slice(-10))):inTab(l,tab));
  const out=r.slice(0,max).map(l=>{
    const c=el("div","c"),w=el("div","r"),b=el("button","","Update");
    c.append(el("div","nm",l.n),el("div","mt",[l.p.slice(0,5)+" "+l.p.slice(5),l.d].filter(Boolean).join(" · ")));
    if(l.b)c.append(el("div","mt","Bill "+l.b));
    if(l.s!=="New")c.append(el("span","st",name(l.s)));
    if(l.p.length===10){const a=el("a","","Call");a.href="tel:+91"+l.p;w.append(a)}
    b.onclick=()=>open_(l);w.append(b);c.append(w);
    return c});
  if(!r.length)out.push(el("div","empty",q?"No customer found.":"Nothing here. All done!"));
  if(r.length>max){const b=el("button","more","Show more");b.onclick=()=>{max+=40;draw()};out.push(b)}
  $("m").replaceChildren(...out)}
function open_(l){
  $("dn").textContent=l.n;$("dp").textContent="What happened? / क्या हुआ?";
  $("do").replaceChildren(...C.map(c=>{const b=el("button","o");b.append(el("i","",c.icon));const w=el("div");w.append(el("strong","",c.label),el("span","",c.hindi));b.append(w);b.setAttribute("aria-current",l.s===c.status);b.onclick=()=>{$("d").close();if(l.s!==c.status)save(l,c.status)};return b}));
  $("d").showModal()}
function toast(x,undo){clearTimeout(timer);$("tx").textContent=x;$("tu").style.display=undo?"":"none";$("tu").onclick=undo;$("t").style.display="flex";timer=setTimeout(()=>$("t").style.display="none",undo?7000:5000)}
async function save(l,s,isUndo){
  if(l.busy)return;const was=l.s;l.busy=1;l.s=s;draw();toast("Saving…");
  try{const r=await fetch("/zohoupdate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:l.id,status:s})});if(!r.ok)throw 0;
    toast(l.n+": "+(isUndo?"changed back":name(s)+" ✓"),isUndo?null:()=>save(l,was,1))}
  catch(e){l.s=was;draw();toast("Not saved. Check your internet and try again.")}
  l.busy=0}
$("q").oninput=()=>{max=40;draw()};$("dx").onclick=()=>$("d").close();$("d").onclick=e=>{if(e.target===$("d"))$("d").close()};
draw();
</script></body></html>`;
}
