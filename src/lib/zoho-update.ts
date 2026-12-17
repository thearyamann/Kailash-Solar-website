import { LEAD_STATUS } from "@/lib/lead-status";

/**
 * Team page (/zohoupdate): tap a customer, tap what happened, and the Zoho status changes. The automatic WhatsApp
 * messages follow that status (src/lib/engage.ts, src/lib/whatsapp-bot.ts). Owner's request, 17 Dec 2026.
 */
export const UPDATE_FIELDS = ["Full_Name", "Phone", "Mobile", "Lead_Status", "Rating", "Created_Time"];

const S = LEAD_STATUS;
const LABEL: Record<string, string> = {
  [S.VISIT_SCHEDULED]: "Visit booked",
  [S.VISIT_DONE]: "Visit done",
  [S.WON]: "Won",
  [S.CALL_BACK]: "Call later",
  [S.NOT_INTERESTED]: "Not interested",
  [S.JUNK]: "Closed",
};

/**
 * The process (owner, 17 Dec 2026), one step after the other: call → visit booked → visit done → won. Each step offers
 * only what can really happen next; the first one is the normal way forward. `back` corrects a wrong tap later on.
 */
const AFTER_CALL = [S.VISIT_SCHEDULED, S.CALL_BACK, S.NOT_INTERESTED];
export const NEXT: Record<string, { to: string[]; back?: string }> = {
  [S.NEW]: { to: AFTER_CALL },
  [S.NOT_REACHABLE]: { to: AFTER_CALL },
  [S.QUALIFIED]: { to: AFTER_CALL },
  [S.CALL_BACK]: { to: [S.VISIT_SCHEDULED, S.NOT_INTERESTED] },
  [S.VISIT_SCHEDULED]: { to: [S.VISIT_DONE, S.CALL_BACK, S.NOT_INTERESTED], back: S.NEW },
  [S.VISIT_DONE]: { to: [S.WON, S.NOT_INTERESTED], back: S.VISIT_SCHEDULED },
  [S.QUOTATION_SENT]: { to: [S.WON, S.NOT_INTERESTED], back: S.VISIT_SCHEDULED },
  [S.WON]: { to: [], back: S.VISIT_DONE },
  [S.NOT_INTERESTED]: { to: [S.VISIT_SCHEDULED, S.CALL_BACK] },
  [S.NOT_QUALIFIED]: { to: [S.VISIT_SCHEDULED, S.CALL_BACK] },
  [S.JUNK]: { to: [S.VISIT_SCHEDULED, S.CALL_BACK] },
};
/** May the team go from one status to the other? Also checked on the server, so no step can be skipped. */
export const mayMove = (from: string, to: string) => {
  const step = NEXT[from] || NEXT[S.NEW];
  return step.to.includes(to) || step.back === to;
};

/** Every status Zoho knows. */
export const ALL_STATUSES: string[] = Object.values(LEAD_STATUS);

const TABS = [
  { key: "new", label: "New", hint: "Call them, then tap what they said.", statuses: [S.NEW, S.NOT_REACHABLE, S.QUALIFIED] },
  { key: "later", label: "Later", hint: "Call them again, then tap what they said.", statuses: [S.CALL_BACK] },
  { key: "booked", label: "Booked", hint: "After the visit, tap Visit done.", statuses: [S.VISIT_SCHEDULED] },
  { key: "visited", label: "Visited", hint: "Tap Won when they order.", statuses: [S.VISIT_DONE, S.QUOTATION_SENT] },
  { key: "closed", label: "Closed", hint: "Won and not interested.", statuses: [S.WON, S.NOT_INTERESTED, S.NOT_QUALIFIED, S.JUNK] },
];

/** JSON that is safe inside a <script> tag. */
const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");

/** One Zoho lead as the page needs it (short keys: less to download on a phone). */
export const toRow = (l: any) => ({
  id: String(l.id),
  n: String(l.Full_Name || "Customer"),
  p: String(l.Phone || l.Mobile || "").replace(/\D/g, "").slice(-10),
  s: String(l.Lead_Status || LEAD_STATUS.NEW),
  b: String(l.Rating || ""),
  d: l.Created_Time ? new Date(l.Created_Time).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }) : "",
});

/** The page itself, without customers: it opens at once and then loads them. */
export function renderUpdatePage(): string {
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
nav{display:flex;gap:6px;padding:12px 0}
nav button{flex:1;min-width:0;height:56px;padding:0 2px;line-height:1.25;white-space:nowrap;border-radius:14px;border:1px solid #D5E0F0;background:#fff;font-size:14px;font-weight:600}
nav button[aria-pressed=true]{background:#133B76;border-color:#133B76;color:#fff}
nav b{display:block;font-weight:600;opacity:.7;min-height:18px}
main.in{padding-top:14px;padding-bottom:96px}
.c{background:#fff;border:1px solid #D5E0F0;border-radius:18px;margin-bottom:12px;padding:16px}
.h{display:flex;gap:12px;align-items:flex-start}.i{flex:1;min-width:0}
.nm{font-weight:700;font-size:18px;overflow-wrap:anywhere}.mt{font-size:15px;color:#5B6B85;margin-top:4px}
.st{display:inline-block;margin-top:10px;font-size:14px;font-weight:600;color:#133B76;background:#E6EEFA;border-radius:8px;padding:4px 10px}
.call{flex:none;height:48px;padding:0 20px;border-radius:14px;display:grid;place-items:center;background:#FFC20E;color:#133B76;font-weight:700;font-size:16px;text-decoration:none}
.r{display:flex;gap:8px;margin-top:14px}
.r button{flex:1;min-width:0;min-height:54px;padding:6px 4px;border-radius:14px;border:1px solid #B9C8DF;background:#fff;color:#133B76;font-weight:600;font-size:15px;line-height:1.2}
.r .go{flex:1.25;background:#133B76;border-color:#133B76;color:#fff;font-weight:700}.r button:active{opacity:.75}
.bk{border:0;background:none;padding:14px 0 0;color:#5B6B85;font-size:14px;text-decoration:underline;text-underline-offset:3px}
.hint{margin:0 0 12px;color:#5B6B85;font-size:15px}
.k{height:158px;animation:k 1.1s ease-in-out infinite alternate}@keyframes k{to{opacity:.45}}@media(prefers-reduced-motion:reduce){.k{animation:none}}
.more{width:100%;height:48px;border-radius:14px;border:1px solid #D5E0F0;background:#fff;font-weight:600;color:#133B76}
.empty{text-align:center;color:#5B6B85;padding:48px 16px}
#t{position:fixed;left:16px;right:16px;bottom:calc(16px + env(safe-area-inset-bottom));max-width:528px;margin:0 auto;background:#133B76;color:#fff;border-radius:14px;padding:6px 6px 6px 16px;min-height:52px;display:none;align-items:center;justify-content:space-between;gap:12px;font-size:15px;z-index:3}
#t button{height:40px;padding:0 16px;border:0;border-radius:10px;background:#FFC20E;color:#133B76;font-weight:700}
</style></head><body>
<header><div class="in"><h1>Update customers</h1><input id="q" type="search" placeholder="Search name or phone" aria-label="Search name or phone" autocomplete="off"><nav id="n"></nav></div></header>
<main class="in" id="m"></main>
<div id="t" role="status"><span id="tx"></span><button id="tu">Undo</button></div>
<script>
let M={};const L=[],N=${json(NEXT)},W=${json(LABEL)},T=${json(TABS)};
const $=i=>document.getElementById(i),el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const name=s=>W[s]||s,step=s=>N[s]||N.New;
let tab="new",max=40,timer,state="loading";
const inTab=(l,k)=>T.find(t=>t.key===k).statuses.includes(l.s);
function draw(){
  const q=$("q").value.trim().toLowerCase(),d=q.replace(/\\D/g,"");
  $("n").replaceChildren(...T.map(t=>{const b=el("button","",t.label);b.append(el("b","",L.length?L.filter(l=>inTab(l,t.key)).length:""));b.setAttribute("aria-pressed",!q&&tab===t.key);b.onclick=()=>{tab=t.key;max=40;$("q").value="";draw();scrollTo(0,0)};return b}));
  const r=L.filter(l=>q?l.n.toLowerCase().includes(q)||(d.length>2&&l.p.includes(d.slice(-10))):inTab(l,tab));
  const out=r.slice(0,max).map(l=>{
    const c=el("div","c"),h=el("div","h"),i=el("div","i"),w=el("div","r"),st=step(l.s);
    i.append(el("div","nm",l.n),el("div","mt",[l.p.slice(0,5)+" "+l.p.slice(5),l.d].filter(Boolean).join(" · ")));
    if(l.b)i.append(el("div","mt","Bill "+l.b));
    if(M[l.id]==="sent")i.append(el("div","mt","WhatsApp message sent ✓"));
    if(q||tab==="closed")i.append(el("span","st",name(l.s)));
    h.append(i);
    if(l.p.length===10){const a=el("a","call","Call");a.href="tel:+91"+l.p;h.append(a)}
    c.append(h);
    st.to.forEach((x,k)=>{const b=el("button",k?"":"go",name(x));b.onclick=()=>save(l,x);w.append(b)});
    if(st.to.length)c.append(w);
    if(st.back){const b=el("button","bk","Wrong? Move back to “"+name(st.back)+"”");b.onclick=()=>save(l,st.back);c.append(b)}
    return c});
  if(!r.length&&state==="loading")for(let i=0;i<4;i++)out.push(el("div","c k"));
  else if(!r.length&&state==="ok")out.push(el("div","empty",q?"No customer found.":"Nothing here. All done!"));
  if(state==="error"){const b=el("button","more","Could not load customers. Tap to try again");b.onclick=()=>load();out.unshift(b)}
  if(r.length>max){const b=el("button","more","Show more");b.onclick=()=>{max+=40;draw()};out.push(b)}
  if(!q)out.unshift(el("p","hint",T.find(t=>t.key===tab).hint));
  $("m").replaceChildren(...out)}
function toast(x,undo){if(!x)return;clearTimeout(timer);$("tx").textContent=x;$("tu").style.display=undo?"":"none";$("tu").onclick=undo;$("t").style.display="flex";timer=setTimeout(()=>$("t").style.display="none",undo?7000:5000)}
async function save(l,s,isUndo){
  if(l.busy)return;clearTimeout(l.go);const was=l.s;l.busy=1;l.s=s;draw();toast("Saving…");
  try{const r=await fetch("/zohoupdate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(isUndo?{id:l.id,undo:1}:{id:l.id,status:s})});if(r.status===401){location.reload();return}
    if(r.status===409){const j=await r.json();l.s=j.status;l.busy=0;draw();toast(l.n+" was already changed to “"+name(j.status)+"”.");return}
    if(!r.ok)throw 0;const j=await r.json();
    L.forEach(x=>{if(j.ids.includes(x.id))x.s=s});draw();
    clearTimeout(l.go);if(!isUndo&&(j.message==="free"||j.message==="paid"))l.go=setTimeout(()=>send(l,j.main),8000);
    toast(l.n+": "+(isUndo?"changed back":name(s)+" ✓"+(j.message==="free"?" Free WhatsApp message will go.":j.message==="paid"?" Paid WhatsApp message will go (about ₹1).":j.message==="nophone"?" No WhatsApp message: the phone number is not correct.":j.message==="waiting"?" No WhatsApp message: Meta has not approved it.":"")),isUndo?null:()=>save(l,was,1))}
  catch(e){l.s=was;draw();toast("Not saved. Check your internet and try again.")}
  l.busy=0}
$("q").oninput=()=>{max=40;draw()};
async function send(l,id){
  try{const r=await fetch("/zohoupdate",{method:"POST",keepalive:true,headers:{"Content-Type":"application/json"},body:JSON.stringify({send:id})});
    const j=await r.json();if(j.sent)toast(l.n+": WhatsApp message sent ✓");setTimeout(sentList,20000)}catch(e){}}
async function sentList(){try{const r=await fetch("/zohoupdate?sent=1");if(r.ok){M=await r.json();draw()}}catch(e){}}
async function load(){
  state="loading";draw();
  try{for(let p=1;p<=10;p++){
    const r=await fetch("/zohoupdate?rows="+p);if(r.status===401){location.reload();return}if(!r.ok)throw 0;
    const j=await r.json(),have=new Set(L.map(l=>l.id));L.push(...j.rows.filter(x=>!have.has(x.id)));
    if(!j.more)break;draw()}
    state="ok"}catch(e){state="error"}
  draw()}
load().then(sentList);
</script></body></html>`;
}

/** `error` is one of our own fixed texts. */
export function renderLoginPage(error = ""): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Log in – Kailash Solar</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:#EEF3FA;color:#16233B;font-family:Inter,-apple-system,'Segoe UI',Arial,sans-serif}
form{width:100%;max-width:380px;background:#fff;border:1px solid #D5E0F0;border-radius:22px;padding:24px 20px}
h1{margin:0;font-size:24px;color:#133B76}p{margin:6px 0 20px;color:#5B6B85;font-size:16px}label{display:block;font-weight:600;margin-bottom:8px}
.f{position:relative}input{width:100%;height:54px;border:1px solid #B9C8DF;border-radius:14px;padding:0 76px 0 16px;font:inherit;font-size:17px;color:inherit;background:#fff;outline:0}input:focus{border:2px solid #133B76}
input[aria-invalid=true]{border:2px solid #C2410C}.e{margin:10px 0 0;padding:12px 14px;border-radius:12px;background:#FFF1E8;color:#9A3412;font-weight:600;font-size:16px}
button{font:inherit;font-weight:700;cursor:pointer;border:0}.s{position:absolute;right:5px;top:5px;height:44px;padding:0 12px;background:none;color:#133B76;font-size:15px}
.g{width:100%;height:54px;margin-top:18px;border-radius:14px;background:#133B76;color:#fff;font-size:17px}.g:disabled{opacity:.6}
</style></head><body><form method="post" action="/zohoupdate" id="l"><h1>Update customers</h1><p>Kailash Solar team</p>
<label for="p">Password</label><div class="f"><input id="p" name="password" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" autofocus${error ? ' aria-invalid="true" aria-describedby="e"' : ""}><button type="button" class="s" id="s">Show</button></div>
${error ? `<div class="e" id="e" role="alert">${error}</div>` : ""}<button class="g" id="g">Log in</button></form>
<script>const p=document.getElementById("p"),s=document.getElementById("s"),g=document.getElementById("g");s.onclick=()=>{const h=p.type==="password";p.type=h?"text":"password";s.textContent=h?"Hide":"Show";p.focus()};document.getElementById("l").onsubmit=()=>{g.disabled=true;g.textContent="Checking…"};addEventListener("pageshow",()=>{g.disabled=false;g.textContent="Log in"})</script></body></html>`;
}
