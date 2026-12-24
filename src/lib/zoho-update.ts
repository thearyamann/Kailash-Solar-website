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
  // "Call later" again = called, they still want a later call (restarts the call-later reminders).
  [S.CALL_BACK]: { to: [S.VISIT_SCHEDULED, S.CALL_BACK, S.NOT_INTERESTED] },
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

/** A comment typed on the team page ("what did the customer say?"), kept as a Zoho note. */
export const COMMENT_TITLE = /^Team comment @/;
export const commentTitle = (by = "") => `Team comment @${new Date().toISOString()}${by ? ` | ${by}` : ""}`;

/** Every status Zoho knows. */
export const ALL_STATUSES: string[] = Object.values(LEAD_STATUS);

/** Three places at the bottom of the page, each with two lists. `ask` is the one question for the open customer. */
const TABS = [
  {
    key: "call",
    label: "To call",
    lists: [
      { label: "New", ask: "What did they say?", statuses: [S.NEW, S.NOT_REACHABLE, S.QUALIFIED] },
      { label: "Call later", ask: "What did they say?", statuses: [S.CALL_BACK] },
    ],
  },
  {
    key: "visit",
    label: "Visits",
    lists: [
      { label: "Booked", ask: "Is the visit done?", statuses: [S.VISIT_SCHEDULED] },
      { label: "Visit done", ask: "Did they order?", statuses: [S.VISIT_DONE, S.QUOTATION_SENT] },
    ],
  },
  {
    key: "closed",
    label: "Closed",
    lists: [
      { label: "Won", ask: "Our customer 🏆", statuses: [S.WON] },
      { label: "Not interested", ask: "Did they change their mind?", statuses: [S.NOT_INTERESTED, S.NOT_QUALIFIED, S.JUNK] },
    ],
  },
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
  d: l.Created_Time ? dayLabel(new Date(l.Created_Time)) : "",
});

const ist = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
function dayLabel(d: Date): string {
  if (ist(d) === ist(new Date())) return "Today";
  if (ist(d) === ist(new Date(Date.now() - 86_400_000))) return "Yesterday";
  return d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });
}

/** Added to the phone's home screen, the page opens like an app, without the browser's bars. */
export const MANIFEST = {
  name: "Kailash Solar – Customers",
  short_name: "Customers",
  start_url: "/zohoupdate",
  scope: "/zohoupdate",
  display: "standalone",
  background_color: "#F1F5FB",
  theme_color: "#133B76",
  icons: [{ src: "/favicon-192x192.png", sizes: "192x192", type: "image/png", purpose: "any" }],
};
const APP_TAGS = `<link rel="manifest" href="/zohoupdate?manifest=1"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Customers"><meta name="apple-mobile-web-app-status-bar-style" content="black">
`;

const ICON = {
  call: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
  visit: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  closed: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12.2 2.4 2.4 4.8-5"/>',
};
const svg = (d: string) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

/**
 * The page itself, without customers: it opens at once and then loads them. One customer is open at a time, with one
 * question and big buttons; after the answer the next one opens by itself.
 */
export function renderUpdatePage(name = ""): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><meta name="theme-color" content="#133B76">
${APP_TAGS}<title>Customers – Kailash Solar</title>
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
/* Like an app: the bars stand still and only the list scrolls. With page scrolling, the phone's browser bar moves and leaves a gap under the bottom bar. */
html,body{height:100%;overflow:hidden;overscroll-behavior:none}
body{margin:0;display:flex;flex-direction:column;height:100vh;height:100dvh;background:#fff;color:#16233B;font-family:Inter,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;touch-action:manipulation;-webkit-text-size-adjust:100%}
#s{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:#F1F5FB}
button,input{font:inherit;color:inherit}button{cursor:pointer}button:focus-visible,a:focus-visible{outline:3px solid #7FA8E6;outline-offset:2px}
.in{max-width:560px;margin:0 auto;padding:0 16px}
header{flex:none;background:#133B76;padding:calc(12px + env(safe-area-inset-top)) 0 12px}
input{display:block;width:100%;height:46px;border:0;border-radius:12px;background:#fff;padding:0 16px;font-size:16px;outline:0}
input:focus{outline:3px solid #FFC20E}
.seg{display:flex;background:#DFE8F5;border-radius:12px;padding:4px;margin:16px 0}
.seg button{flex:1;height:42px;border:0;border-radius:9px;background:none;font-size:15px;font-weight:600;color:#4B5D7A}
.seg button[aria-pressed=true]{background:#fff;color:#133B76}.seg b{font-weight:600;opacity:.6;margin-left:4px}
.c{background:#fff;border:1px solid #DCE5F2;border-radius:16px;margin-bottom:8px;overflow:hidden}
.c.on{border:2px solid #133B76;margin:12px 0}
.h{display:flex;align-items:center;width:100%;padding:0 0 0 16px;min-height:68px}
.w{flex:1;min-width:0;border:0;background:none;text-align:left;padding:12px 8px 12px 0}
.nm{font-weight:700;font-size:17px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.on .nm{font-size:21px;white-space:normal;overflow-wrap:anywhere}
.mt{font-size:14px;color:#5B6B85;margin-top:3px}.on .mt{font-size:16px}
.ph{flex:none;width:60px;align-self:stretch;display:grid;place-items:center;color:#133B76}
.a{padding:0 16px 16px}
.call{display:flex;align-items:center;justify-content:center;gap:10px;height:56px;border-radius:14px;background:#FFC20E;color:#133B76;font-weight:700;font-size:18px;text-decoration:none}
.q{margin:20px 0 10px;font-size:17px;font-weight:700}
.g{width:100%;height:56px;border:0;border-radius:14px;background:#133B76;color:#fff;font-size:18px;font-weight:700}
.two{display:flex;gap:10px;margin-top:10px}.two button{flex:1;height:52px;border:1px solid #C5D3E8;border-radius:14px;background:#fff;color:#133B76;font-size:16px;font-weight:600}
.two button:active{background:#E6EEFA}
.bk{display:block;width:100%;border:0;background:none;padding:16px 0 0;color:#5B6B85;font-size:14px}
.st{display:inline-block;font-size:13px;font-weight:600;color:#133B76;background:#E6EEFA;border-radius:7px;padding:3px 8px;margin-top:6px}
.k{height:68px;animation:k 1.1s ease-in-out infinite alternate}@keyframes k{to{opacity:.45}}@media(prefers-reduced-motion:reduce){.k{animation:none}}
.more{width:100%;height:50px;border-radius:14px;border:1px solid #C5D3E8;background:#fff;font-weight:600;color:#133B76}
#m{padding-bottom:88px}
.empty{text-align:center;color:#5B6B85;padding:56px 16px;font-size:17px}
nav{flex:none;position:relative;z-index:3;background:#fff;border-top:1px solid #DCE5F2;padding-bottom:env(safe-area-inset-bottom)}
nav .in{display:flex;padding:0 8px}nav button{flex:1;height:66px;border:0;background:none;color:#6B7A93;font-size:13px;font-weight:600;display:grid;place-items:center;align-content:center;gap:3px}
nav button[aria-current=true]{color:#133B76}nav button[aria-current=true] svg{stroke-width:2.4}
#t{position:absolute;left:16px;right:16px;bottom:calc(100% + 12px);max-width:528px;margin:0 auto;background:#16233B;color:#fff;border-radius:14px;padding:6px 6px 6px 16px;min-height:54px;display:none;align-items:center;justify-content:space-between;gap:12px;font-size:15px;line-height:1.3;z-index:4}
#t button{flex:none;width:auto;display:block;height:42px;font-size:15px;padding:0 18px;border:0;border-radius:10px;background:#FFC20E;color:#133B76;font-weight:700}
.cp{display:inline-block;font-size:13px;font-weight:600;border-radius:7px;padding:3px 8px;margin-top:6px;background:#E7F6EC;color:#166534}.cp.no{background:#FFF1E8;color:#9A3412}
.cm{margin-top:20px;border-top:1px solid #DCE5F2;padding-top:14px}
.cm label{display:block;font-size:15px;font-weight:700;margin-bottom:8px}
.cm textarea{display:block;width:100%;min-height:76px;border:1px solid #B9C8DF;border-radius:12px;padding:10px 12px;font:inherit;font-size:16px;color:inherit;resize:vertical;outline:0}
.cm textarea:focus{border:2px solid #133B76}
.cm .sv{width:100%;height:48px;margin-top:8px;border:1px solid #133B76;border-radius:12px;background:#fff;color:#133B76;font-size:16px;font-weight:700}
.cm .sv:disabled{opacity:.5}
.cl{margin-top:10px;font-size:15px;line-height:1.4}.cl div{padding:8px 0;border-bottom:1px solid #EEF2F8;white-space:pre-wrap;overflow-wrap:anywhere}.cl small{display:block;color:#5B6B85;font-size:13px}
</style></head><body>
<header><div class="in"><input id="q" type="search" placeholder="Search name or phone" aria-label="Search name or phone" autocomplete="off"></div></header>
<div id="s"><main class="in">${name ? "" : `<div class="c" id="nm" style="padding:16px;margin-top:16px"><label for="nmi" style="display:block;font-weight:700;margin-bottom:8px">Your name (one time)</label><input id="nmi" autocomplete="name" placeholder="e.g. Ritik" style="border:1px solid #B9C8DF"><button class="g" id="nms" style="margin-top:10px">Save my name</button></div>`}<div class="seg" id="g"></div><div id="m"></div></main></div>
<nav aria-label="Lists"><div id="t" role="status"><span id="tx"></span><button id="tu">Undo</button></div><div class="in" id="n"></div></nav>
<script>
let M={},C={},K={},D={},ME=${json(name)};const L=[],N=${json(NEXT)},W=${json(LABEL)},T=${json(TABS)},I=${json({ call: svg(ICON.call), visit: svg(ICON.visit), closed: svg(ICON.closed) })};
const $=i=>document.getElementById(i),el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const name=s=>W[s]||s,step=s=>N[s]||N.New;
let tab=0,sub=[0,0,0],on=null,max=30,timer,state="loading";
const listOf=l=>{for(const t of T)for(const x of t.lists)if(x.statuses.includes(l.s))return x;return T[0].lists[0]};
const cur=()=>T[tab].lists[sub[tab]];
function card(l,q){
  const open=l.id===on,c=el("div","c"+(open?" on":"")),h=el("div","h"),w=el("button","w");
  w.append(el("div","nm",l.n),el("div","mt",(open?[l.p.slice(0,5)+" "+l.p.slice(5),l.d]:[l.d,l.b&&"Bill "+l.b]).filter(Boolean).join(" · ")));
  if(open&&l.b)w.append(el("div","mt","Bill "+l.b));
  if(open&&M[l.id]==="sent")w.append(el("div","mt","WhatsApp message sent ✓"));
  if(C[l.id]){const x=C[l.id],d=el("div");d.append(el("span","cp"+(/^Not/.test(x)?" no":""),"Campaign: "+x+(x==="Read"?" ✓✓":x==="Delivered"?" ✓":"")));w.append(d)}
  if(q)w.append(el("span","st",name(l.s)));
  w.setAttribute("aria-expanded",open);w.onclick=()=>{on=open?null:l.id;draw()};h.append(w);c.append(h);
  const tel=l.p.length===10&&"tel:+91"+l.p;
  if(!open){if(tel){const a=el("a","ph");a.href=tel;a.setAttribute("aria-label","Call "+l.n);a.innerHTML=I.call;a.onclick=()=>{on=l.id;setTimeout(draw,300)};h.append(a)}return c}
  const a=el("div","a"),st=step(l.s);
  if(tel){const b=el("a","call");b.href=tel;b.innerHTML=I.call;b.append(el("span","","Call"));a.append(b)}
  a.append(el("div","q",listOf(l).ask));
  const bt=(x,k)=>{const b=el("button",k,name(x));b.onclick=()=>save(l,x);return b};
  if(st.to.length){a.append(bt(st.to[0],"g"));if(st.to.length>1){const t=el("div","two");st.to.slice(1).forEach(x=>t.append(bt(x,"")));a.append(t)}}
  if(st.back){const b=el("button","bk","Wrong? Move back to “"+name(st.back)+"”");b.onclick=()=>save(l,st.back);a.append(b)}
  a.append(comments(l));c.append(a);return c}
const when=t=>new Date(t).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"});
function showC(id,list){const c=K[id];list.replaceChildren(...(Array.isArray(c)?c:[]).map(x=>{const d=el("div","",x.t);d.prepend(el("small","",when(x.at)+(x.by?" · "+x.by:"")));return d}))}
function comments(l){
  const box=el("div","cm"),lb=el("label","","Add a comment"),ta=el("textarea"),sv=el("button","sv","Save comment"),list=el("div","cl");
  ta.id="c"+l.id;lb.htmlFor=ta.id;list.id="cl"+l.id;ta.placeholder="What did the customer say?";ta.value=D[l.id]||"";sv.disabled=!ta.value.trim();
  ta.oninput=()=>{D[l.id]=ta.value;sv.disabled=!ta.value.trim()};sv.onclick=()=>comment(l,ta,sv,list);
  box.append(lb,ta,sv,list);showC(l.id,list);
  if(!K[l.id]){K[l.id]="loading";fetch("/zohoupdate?notes="+l.id).then(r=>r.ok?r.json():null).then(j=>{if(j)K[l.id]=j.comments;else if(!Array.isArray(K[l.id]))K[l.id]=null;const x=$("cl"+l.id);if(x)showC(l.id,x)}).catch(()=>{if(!Array.isArray(K[l.id]))K[l.id]=null})}
  return box}
async function comment(l,ta,sv,list){
  const t=ta.value.trim();if(!t)return;sv.disabled=true;sv.textContent="Saving…";
  try{const r=await fetch("/zohoupdate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:l.id,comment:t})});if(r.status===401){location.reload();return}
    if(!r.ok)throw 0;const j=await r.json();
    K[l.id]=[{at:j.at,t,by:ME},...(Array.isArray(K[l.id])?K[l.id]:[])];D[l.id]="";ta.value="";showC(l.id,list);toast(l.n+": comment saved ✓")}
  catch(e){toast("Comment not saved. Check your internet and try again.")}
  sv.textContent="Save comment";sv.disabled=!ta.value.trim()}
function rows(){const q=$("q").value.trim().toLowerCase(),d=q.replace(/\\D/g,"");
  return [q,L.filter(l=>q?l.n.toLowerCase().includes(q)||(d.length>2&&l.p.includes(d.slice(-10))):cur().statuses.includes(l.s))]}
function draw(){
  const fa=document.activeElement,fid=fa&&fa.tagName==="TEXTAREA"?fa.id:null;
  const [q,r]=rows();
  $("n").replaceChildren(...T.map((t,i)=>{const b=el("button");b.innerHTML=I[t.key];b.append(el("span","",t.label));b.setAttribute("aria-current",!q&&i===tab);b.onclick=()=>{tab=i;max=30;$("q").value="";first();draw();$("s").scrollTop=0};return b}));
  $("g").style.display=q?"none":"";
  $("g").replaceChildren(...T[tab].lists.map((x,i)=>{const b=el("button","",x.label);if(L.length)b.append(el("b","",L.filter(l=>x.statuses.includes(l.s)).length));b.setAttribute("aria-pressed",i===sub[tab]);b.onclick=()=>{sub[tab]=i;max=30;first();draw();$("s").scrollTop=0};return b}));
  $("m").style.marginTop=q?"16px":"";
  const out=r.slice(0,max).map(l=>card(l,q));
  if(!r.length&&state==="loading")for(let i=0;i<6;i++)out.push(el("div","c k"));
  else if(!r.length&&state==="ok")out.push(el("div","empty",q?"No customer found.":"Nobody here. All done! 🎉"));
  if(state==="error"){const b=el("button","more","Could not load customers. Tap to try again");b.onclick=()=>load();out.unshift(b)}
  if(r.length>max){const b=el("button","more","Show more");b.onclick=()=>{max+=30;draw()};out.push(b)}
  $("m").replaceChildren(...out);
  if(fid){const x=$(fid);if(x){x.focus();x.setSelectionRange(x.value.length,x.value.length)}}}
const first=()=>{const r=rows()[1];on=r.length?r[0].id:null};
function toast(x,undo){if(!x)return;clearTimeout(timer);$("tx").textContent=x;$("tu").style.display=undo?"":"none";$("tu").onclick=undo;$("t").style.display="flex";timer=setTimeout(()=>$("t").style.display="none",undo?7000:5000)}
async function save(l,s,isUndo){
  if(l.busy)return;clearTimeout(l.go);const was=l.s,r=rows()[1],at=r.indexOf(l);l.busy=1;l.s=s;
  if(isUndo)on=l.id;else if(!$("q").value.trim()){const x=r[at+1]||r[at-1];on=x?x.id:null}
  draw();toast("Saving…");
  try{const r=await fetch("/zohoupdate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(isUndo?{id:l.id,undo:1}:{id:l.id,status:s})});if(r.status===401){location.reload();return}
    if(r.status===409){const j=await r.json();l.s=j.status;l.busy=0;draw();toast(l.n+" was already changed to “"+name(j.status)+"”.");return}
    if(!r.ok)throw 0;const j=await r.json();
    L.forEach(x=>{if(j.ids.includes(x.id))x.s=s});draw();
    clearTimeout(l.go);if(!isUndo&&(j.message==="free"||j.message==="paid"))l.go=setTimeout(()=>send(l,j.main),8000);
    toast(l.n+": "+(isUndo?"changed back":name(s)+" ✓"+(j.message==="free"?" Free WhatsApp message will go.":j.message==="paid"?" Paid WhatsApp message will go (about ₹1).":j.message==="nophone"?" No WhatsApp message: the phone number is not correct.":j.message==="waiting"?" No WhatsApp message: Meta has not approved it.":"")),isUndo?null:()=>save(l,was,1))}
  catch(e){l.s=was;on=l.id;draw();toast("Not saved. Check your internet and try again.")}
  l.busy=0}
async function send(l,id){
  try{const r=await fetch("/zohoupdate",{method:"POST",keepalive:true,headers:{"Content-Type":"application/json"},body:JSON.stringify({send:id})});
    const j=await r.json();if(j.sent)toast(l.n+": WhatsApp message sent ✓");setTimeout(sentList,20000)}catch(e){}}
async function sentList(){try{const r=await fetch("/zohoupdate?sent=1");if(r.ok){const j=await r.json();M=j.s||{};C=j.c||{};draw()}}catch(e){}}
async function load(){
  state="loading";draw();
  try{for(let p=1;p<=10;p++){
    const r=await fetch("/zohoupdate?rows="+p);if(r.status===401){location.reload();return}if(!r.ok)throw 0;
    const j=await r.json(),have=new Set(L.map(l=>l.id));L.push(...j.rows.filter(x=>!have.has(x.id)));
    if(!on)first();if(!j.more)break;draw()}
    state="ok"}catch(e){state="error"}
  draw()}
$("q").oninput=()=>{max=30;const r=rows();if(r[0])on=r[1].length===1?r[1][0].id:null;else first();draw()};
if($("nms"))$("nms").onclick=async()=>{const v=$("nmi").value.trim();if(!v)return $("nmi").focus();try{const r=await fetch("/zohoupdate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:v})});if(!r.ok)throw 0;ME=(await r.json()).name;$("nm").remove();toast("Thank you, "+ME+" ✓")}catch(e){toast("Not saved. Try again.")}};
load().then(sentList);
</script></body></html>`;
}

/** `error` is one of our own fixed texts. */
export function renderLoginPage(error = "", name = ""): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="theme-color" content="#EEF3FA">
${APP_TAGS}<title>Log in – Kailash Solar</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:16px;background:#EEF3FA;color:#16233B;font-family:Inter,-apple-system,'Segoe UI',Arial,sans-serif}
form{width:100%;max-width:380px;background:#fff;border:1px solid #D5E0F0;border-radius:22px;padding:24px 20px}
h1{margin:0;font-size:24px;color:#133B76}p{margin:6px 0 20px;color:#5B6B85;font-size:16px}label{display:block;font-weight:600;margin-bottom:8px}
.f{position:relative}input{width:100%;height:54px;border:1px solid #B9C8DF;border-radius:14px;padding:0 76px 0 16px;font:inherit;font-size:17px;color:inherit;background:#fff;outline:0}input:focus{border:2px solid #133B76}
input[aria-invalid=true]{border:2px solid #C2410C}.e{margin:10px 0 0;padding:12px 14px;border-radius:12px;background:#FFF1E8;color:#9A3412;font-weight:600;font-size:16px}
button{font:inherit;font-weight:700;cursor:pointer;border:0}.s{position:absolute;right:5px;top:5px;height:44px;padding:0 12px;background:none;color:#133B76;font-size:15px}
.g{width:100%;height:54px;margin-top:18px;border-radius:14px;background:#133B76;color:#fff;font-size:17px}.g:disabled{opacity:.6}
</style></head><body><form method="post" action="/zohoupdate" id="l"><h1>Update customers</h1><p>Kailash Solar team</p>
<label for="n">Your name</label><input id="n" name="name" autocomplete="name" autocapitalize="words" style="padding:0 16px;margin-bottom:14px" value="${name.replace(/[&"<>]/g, "")}" required autofocus>
<label for="p">Password</label><div class="f"><input id="p" name="password" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false"${error ? ' aria-invalid="true" aria-describedby="e"' : ""}><button type="button" class="s" id="s">Show</button></div>
${error ? `<div class="e" id="e" role="alert">${error}</div>` : ""}<button class="g" id="g">Log in</button></form>
<script>const p=document.getElementById("p"),s=document.getElementById("s"),g=document.getElementById("g");s.onclick=()=>{const h=p.type==="password";p.type=h?"text":"password";s.textContent=h?"Hide":"Show";p.focus()};document.getElementById("l").onsubmit=()=>{g.disabled=true;g.textContent="Checking…"};addEventListener("pageshow",()=>{g.disabled=false;g.textContent="Log in"})</script></body></html>`;
}
