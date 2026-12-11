"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as LMap, LayerGroup } from "leaflet";
import "leaflet/dist/leaflet.css";
import { ArrowUpRight, Minus, Plus, X } from "lucide-react";
import { BookVisitModal } from "@/components/BookVisitModal";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { INSTALLATIONS, UPCOMING, DEMO_HOMES, IS_SAMPLE, type Installation, yearlySavingFor } from "@/data/installations";
import { MAP_PREVIEW_KEY, pos, serviceGrid, kmBetween } from "./shared";

// Homepage trust section: a small, clean map of installed homes.
// Leaflet loads only when the section comes near the screen, so the homepage stays fast.

const MIN_ZOOM = 10;
const MAX_ZOOM = 14; // above 14 the street map shows hospital/shop icons, so we stop here

const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
const monthLabel = (d: string) => new Date(d).toLocaleDateString("en-IN", { month: "short", year: "numeric" });

type Colony = { area: string; lat: number; lng: number; n: number };

// Homes number shown in the map texts (owner's figure, 11 Dec 2026).
const HOMES_SHOWN = 130;

// All Kailash homes: installed + installation in progress (those have no install month).
const REAL_HOMES: Installation[] = [
  ...INSTALLATIONS,
  ...UPCOMING.map((u) => ({ ...u, installed: "", photo: "", type: "On-grid" as const })),
];
const WITH_DEMO: Installation[] = [...REAL_HOMES, ...DEMO_HOMES.map((u) => ({ ...u, installed: "", photo: "", type: "On-grid" as const }))];

// "Areas we serve": light rings on an even grid over every part of Meerut + Modipuram
// that has no Kailash home dot nearby (blocked areas left out). Not homes, never counted.
// Owner (11 Dec): show only Kailash homes on the map, no rings. Flip to true to bring them back.
const SHOW_SERVE_RINGS = false;
const GRID = serviceGrid();
// Every known colony (from real + demo homes) to name a ring after its nearest colony.
const NAMED = (() => {
  const m = new Map<string, { area: string; lat: number; lng: number; n: number }>();
  [...INSTALLATIONS, ...UPCOMING, ...DEMO_HOMES].forEach((h) => {
    const c = m.get(h.area) ?? { area: h.area, lat: 0, lng: 0, n: 0 };
    c.lat += h.lat; c.lng += h.lng; c.n += 1; m.set(h.area, c);
  });
  return Array.from(m.values()).map((c) => ({ area: c.area, lat: c.lat / c.n, lng: c.lng / c.n }));
})();
const nearestName = (lat: number, lng: number) =>
  NAMED.reduce((b, c) => (kmBetween(lat, lng, c.lat, c.lng) < kmBetween(lat, lng, b.lat, b.lng) ? c : b), NAMED[0]).area;

// Demo homes only on localhost or with the preview key, never for normal visitors.
function demoOn() {
  // DEMO BRANCH ONLY (demo-170-homes): always show the demo homes on this preview deployment.
  return true;
  if (typeof window === "undefined") return false;
  return process.env.NODE_ENV === "development" || new URLSearchParams(window.location.search).get("preview") === MAP_PREVIEW_KEY;
}

// Capacity shown = average size of the real homes × the homes number shown, rounded to 10 kW.
const KW_SHOWN = Math.round(((REAL_HOMES.reduce((t, h) => t + h.kw, 0) / REAL_HOMES.length) * HOMES_SHOWN) / 10) * 10;

// Homes within ~8 km of Meerut city centre frame the default view.
const nearCity = (i: Installation) => Math.hypot((i.lat - 28.985) * 111, (i.lng - 77.705) * 97) <= 8;

export default function HomeInstallationsMap() {
  const [allowed, setAllowed] = useState(!IS_SAMPLE);
  useEffect(() => {
    if (IS_SAMPLE && new URLSearchParams(window.location.search).get("preview") === MAP_PREVIEW_KEY) setAllowed(true);
  }, []);
  if (!allowed) return null;
  return <Section />;
}

function Section({ compact = false }: { compact?: boolean }) {
  const [HOMES, setHomes] = useState<Installation[]>(REAL_HOMES);
  const [demo, setDemo] = useState(false);
  useEffect(() => { if (demoOn()) { setHomes(WITH_DEMO); setDemo(true); } }, []);
  const [serveSpot, setServeSpot] = useState<string | null>(null);
  const CITY_HOMES = useMemo(() => HOMES.filter(nearCity), [HOMES]);
  const SERVE_SPOTS = useMemo(
    () => GRID.filter((g) => !HOMES.some((h) => kmBetween(g.lat, g.lng, h.lat, h.lng) < 0.55)).map((g) => ({ ...g, area: nearestName(g.lat, g.lng) })),
    [HOMES],
  );
  const sectionRef = useRef<HTMLElement>(null);
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const LRef = useRef<typeof import("leaflet") | null>(null);
  const rendererRef = useRef<import("leaflet").Canvas | null>(null);
  const [near, setNear] = useState(false);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(11);
  const [colony, setColony] = useState<string | null>(null);
  const [selected, setSelected] = useState<Installation | null>(null);

  const stats = useMemo(() => {
    const kw = HOMES.reduce((s, i) => s + i.kw, 0);
    const areas = new Set(HOMES.map((i) => i.area)).size;
    return { homes: HOMES.length, kw, areas };
  }, [HOMES]);

  const colonies = useMemo<Colony[]>(() => {
    const m = new Map<string, Colony>();
    HOMES.forEach((i) => {
      const c = m.get(i.area) ?? { area: i.area, lat: 0, lng: 0, n: 0 };
      c.lat += i.lat;
      c.lng += i.lng;
      c.n += 1;
      m.set(i.area, c);
    });
    return Array.from(m.values()).map((c) => ({ ...c, lat: c.lat / c.n, lng: c.lng / c.n })).sort((a, b) => b.n - a.n);
  }, [HOMES]);
  const chips = colonies.slice(0, 10);
  const colonyCount = colony ? colonies.find((c) => c.area === colony)?.n ?? 0 : 0;

  // Start loading the map shortly before the section scrolls into view.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && (setNear(true), io.disconnect()), { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near || !mapEl.current || mapRef.current) return;
    let cancelled = false;
    (async () => {
      const L = await import("leaflet");
      if (cancelled || !mapEl.current) return;
      LRef.current = L;
      const touch = window.matchMedia("(pointer: coarse)").matches;
      const map = L.map(mapEl.current, {
        zoomControl: false,
        attributionControl: false,
        minZoom: MIN_ZOOM,
        maxZoom: MAX_ZOOM,
        zoomSnap: 0.5,
        scrollWheelZoom: false, // never trap page scrolling
        dragging: compact || !touch, // on the page, phones scroll the page; in the full-screen map, drag freely
        touchZoom: touch,
        bounceAtZoomLimits: false,
        maxBounds: L.latLngBounds([28.6, 77.3], [29.35, 78.05]),
        maxBoundsViscosity: 0.8,
      });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, className: "ksh-tiles" }).addTo(map);
      L.control.attribution({ prefix: false, position: "bottomright" }).addAttribution('<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OSM</a>').addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      let fitting = false;
      const fitAll = () => {
        fitting = true;
        // Default view: Meerut city + Modipuram; far villages show when the visitor zooms out.
        map.fitBounds(L.latLngBounds(CITY_HOMES.map(pos)), { padding: [28, 28], animate: false });
        fitting = false;
      };
      fitAll();
      map.on("zoomend", () => setZoom(map.getZoom()));
      map.on("click", () => { setSelected(null); setServeSpot(null); });
      let touched = false;
      map.on("dragstart zoomstart", () => { if (!fitting) touched = true; });
      // Keep all homes in view while the layout settles (until the visitor moves the map).
      const ro = new ResizeObserver(() => { map.invalidateSize(); if (!touched) fitAll(); });
      ro.observe(mapEl.current);
      map.on("unload", () => ro.disconnect());
      mapRef.current = map;
      setZoom(map.getZoom());
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [near]);

  useEffect(() => () => { mapRef.current?.remove(); mapRef.current = null; }, []);

  // Draw every home as its own blue dot (no grouping), so the map shows how many homes there are.
  useEffect(() => {
    const L = LRef.current;
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!ready || !L || !map || !layer) return;
    layer.clearLayers();
    const r = zoom < 11.5 ? 3.5 : zoom < 13 ? 4 : 5;
    const renderer = (rendererRef.current ??= L.canvas({ padding: 0.5, tolerance: 8 }));
    if (SHOW_SERVE_RINGS) {
      SERVE_SPOTS.forEach((sp) => {
        const ring = L.circleMarker([sp.lat, sp.lng], { renderer, radius: r * 0.8, color: "#133B76", weight: 1.2, opacity: 0.35, fillColor: "#FFFFFF", fillOpacity: 0.9 });
        ring.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          setSelected(null);
          setServeSpot(sp.area);
        });
        ring.addTo(layer);
      });
    }
    HOMES.forEach((i) => {
      const on = selected?.id === i.id;
      const dot = L.circleMarker(pos(i), { renderer, radius: on ? r + 2.5 : r, color: "#FFFFFF", weight: on ? 2 : 1.5, opacity: 1, fillColor: "#133B76", fillOpacity: 1 });
      dot.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        setServeSpot(null);
        setSelected(i);
        setColony(i.area);
      });
      dot.addTo(layer);
    });
  }, [ready, zoom, selected, HOMES, demo, SERVE_SPOTS]);

  const pickColony = (c: Colony | null) => {
    setSelected(null);
    setColony(c?.area ?? null);
    const map = mapRef.current;
    const L = LRef.current;
    if (!map || !L) return;
    if (!c) map.flyToBounds(L.latLngBounds(CITY_HOMES.map(pos)), { padding: [28, 28], duration: 0.8 });
    else map.flyTo([c.lat, c.lng], 13.5, { duration: 0.8 });
  };

  const mapBox = (
          <div className={compact ? "relative h-full rounded-[20px] overflow-hidden bg-[#F7F8FA] isolate" : "relative h-[420px] md:h-[540px] rounded-[28px] overflow-hidden bg-[#F7F8FA] isolate"}>
            <div ref={mapEl} className="absolute inset-0" aria-label="Map of Kailash Solar homes" />
            {!ready && <div className="absolute inset-0 animate-pulse bg-[#F7F8FA]" />}

            {colony && !selected && (
              <div className="absolute top-3 left-3 right-14 z-[500] rounded-2xl bg-white/95 px-4 py-2.5 flex items-center gap-3">
                <span className="text-lg font-bold text-[#133B76]">{colonyCount}</span>
                <span className="text-sm font-semibold text-slate-700 leading-tight">Kailash homes in {colony}</span>
              </div>
            )}

            <div className="absolute top-3 right-3 z-[500] flex flex-col rounded-2xl bg-white/95 overflow-hidden">
              <button aria-label="Zoom in" onClick={() => mapRef.current?.zoomIn(1)} className="w-10 h-10 grid place-items-center text-slate-700 disabled:opacity-30" disabled={zoom >= MAX_ZOOM}>
                <Plus className="w-4 h-4" />
              </button>
              <button aria-label="Zoom out" onClick={() => mapRef.current?.zoomOut(1)} className="w-10 h-10 grid place-items-center text-slate-700 disabled:opacity-30" disabled={zoom <= MIN_ZOOM}>
                <Minus className="w-4 h-4" />
              </button>
            </div>

            {SHOW_SERVE_RINGS && !selected && !serveSpot && (
              <div className="absolute left-3 bottom-3 z-[500] rounded-full bg-white/95 px-3 py-1.5 flex items-center gap-3 text-[11.5px] font-semibold text-slate-700">
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#133B76] ring-[1.5px] ring-white" /> Kailash homes</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-white border-[1.5px] border-[#133B76]/60" /> Areas we serve</span>
              </div>
            )}

            {serveSpot && !selected && (
              <div className="absolute left-3 right-3 bottom-3 md:left-auto md:w-[340px] z-[500] rounded-3xl bg-white p-4">
                <button aria-label="Close" onClick={() => setServeSpot(null)} className="absolute top-3 right-3 w-8 h-8 grid place-items-center rounded-full bg-[#F4F6F9] text-slate-600">
                  <X className="w-4 h-4" />
                </button>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Area we serve</p>
                <p className="font-bold text-slate-900 leading-snug pr-10">We install rooftop solar in {serveSpot}</p>
                <p className="text-sm text-slate-600">Be the first Kailash home here.</p>
                <BookVisitModal>
                  <button className="mt-3 w-full h-11 rounded-2xl bg-[#133B76] text-white font-semibold text-[15px] flex items-center justify-center gap-1.5">
                    Book free visit now <ArrowUpRight className="w-4 h-4" />
                  </button>
                </BookVisitModal>
              </div>
            )}

            {selected && (
              <div className="absolute left-3 right-3 bottom-3 md:left-auto md:w-[340px] z-[500] rounded-3xl bg-white p-4">
                <button aria-label="Close" onClick={() => setSelected(null)} className="absolute top-3 right-3 w-8 h-8 grid place-items-center rounded-full bg-[#F4F6F9] text-slate-600">
                  <X className="w-4 h-4" />
                </button>
                <div className="flex gap-3 items-center pr-10">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{selected.region}{selected.installed ? ` · ${monthLabel(selected.installed)}` : ""}</p>
                    <p className="font-bold text-slate-900 leading-snug">{selected.kw} kW home in {selected.area}</p>
                    <p className="text-sm text-slate-600">Saves about {inr(yearlySavingFor(selected.kw))}/yr</p>
                  </div>
                </div>
                <BookVisitModal>
                  <button className="mt-3 w-full h-11 rounded-2xl bg-[#133B76] text-white font-semibold text-[15px] flex items-center justify-center gap-1.5">
                    Book free visit now <ArrowUpRight className="w-4 h-4" />
                  </button>
                </BookVisitModal>
              </div>
            )}
          </div>
  );

  const styles = (
      <style jsx global>{`
        .ksh-tiles { filter: grayscale(1) contrast(.82) brightness(1.12); opacity: .5; }
        #installed-homes .leaflet-container { background: #F7F8FA; }
        .ksh-chip { flex: 1 1 auto; text-align: center; white-space: nowrap; height: 36px; padding: 0 14px; border-radius: 999px; background: #F4F6F9; color: #334155; font-size: 14px; font-weight: 600; transition: background .15s ease, color .15s ease; }
        .ksh-chip:hover { background: #E9EDF3; }
        .ksh-chip.on { background: #133B76; color: #fff; }
        #installed-homes .leaflet-control-attribution { background: rgba(255,255,255,.7); font-size: 9px; padding: 0 6px; border-top-left-radius: 8px; }
      `}</style>
  );

  if (compact) {
    return (
      <section ref={sectionRef} id="installed-homes" className="h-full w-full min-w-0 flex flex-col bg-white">
        <div className="px-5 pt-5 pb-3 pr-14">
          <p className="text-[12px] font-semibold text-slate-500 flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-[#133B76]" /> Kailash homes</p>
          <h2 className="text-[20px] font-bold font-montserrat text-slate-900 leading-tight mt-1">{HOMES_SHOWN}+ homes powered by Kailash Solar</h2>
        </div>
        <div className="flex gap-2 overflow-x-auto px-5 pb-3 ks-noscroll">
          <button onClick={() => pickColony(null)} className={`ksh-chip !flex-none ${colony === null ? "on" : ""}`}>All</button>
          {chips.map((c) => (
            <button key={c.area} onClick={() => pickColony(c)} className={`ksh-chip !flex-none ${colony === c.area ? "on" : ""}`}>{c.area}</button>
          ))}
        </div>
        <div className="flex-1 min-h-0 px-3 pb-[max(12px,env(safe-area-inset-bottom))]">{mapBox}</div>
        {styles}
      </section>
    );
  }

  return (
    <section ref={sectionRef} id="installed-homes" className="py-12 lg:py-24 bg-white">
      <div className="container mx-auto px-4">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)] gap-6 lg:gap-12 items-center">
          <div>
            <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-500 mb-3">
              <span className="w-2 h-2 rounded-full bg-[#133B76]" /> Kailash homes
            </p>
            <h2 className="text-3xl md:text-5xl font-bold font-montserrat text-slate-900 leading-[1.15] mb-4">
              Meerut&apos;s No.1 trusted <span className="text-[#F7931E]">solar brand.</span>
            </h2>
            <p className="text-[16px] md:text-lg text-slate-600 font-medium mb-6 md:mb-8">
              {HOMES_SHOWN}+ families across Meerut and Modipuram chose Kailash Solar. Tap your colony to see your neighbours who already save with us.
            </p>
            <dl className="grid grid-cols-3 gap-3 mb-6 md:mb-8">
              {[
                { k: "Homes", v: `${HOMES_SHOWN}+` },
                { k: "Capacity", v: `${KW_SHOWN} kW` },
                { k: "Colonies", v: `${stats.areas}` },
              ].map((s) => (
                <div key={s.k} className="rounded-2xl bg-[#F4F6F9] px-4 py-3">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{s.k}</dt>
                  <dd className="text-xl md:text-2xl font-bold text-[#133B76] mt-0.5">{s.v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => pickColony(null)} className={`ksh-chip ${colony === null ? "on" : ""}`}>All</button>
              {chips.map((c) => (
                <button key={c.area} onClick={() => pickColony(c)} className={`ksh-chip ${colony === c.area ? "on" : ""}`}>
                  {c.area}
                </button>
              ))}
            </div>
          </div>

          {mapBox}
        </div>
      </div>

      {styles}
    </section>
  );
}

// Booking page: a small pill over the photo. Tapping it opens the homes map full screen;
// closing it returns to the form with everything typed still in place.
export function HomesMapPill({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [homes, setHomesList] = useState<Installation[]>(REAL_HOMES);
  useEffect(() => { if (demoOn()) setHomesList(WITH_DEMO); }, []);
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        className={`ksp-card flex items-center gap-2.5 p-1 pr-1.5 rounded-[16px] bg-white text-left active:scale-[0.97] transition-transform ${className}`}
      >
        <MiniDots homes={homes} />
        <span className="ksp-text leading-tight pr-1">
          <span className="block text-[13.5px] font-bold font-montserrat text-slate-900">{HOMES_SHOWN}+ homes</span>
          <span className="block text-[11px] font-medium text-slate-500">powered by Kailash Solar</span>
        </span>
        <span className="ksp-btn self-center inline-flex items-center h-9 px-4 rounded-full bg-[#133B76] text-white text-[13px] font-bold">Open map</span>
      </button>
      <style>{`
        @keyframes kspPop { 0% { opacity: 0; transform: scale(.7); } 70% { opacity: 1; transform: scale(1.06); } 100% { opacity: 1; transform: scale(1); } }
        @keyframes kspReveal { from { clip-path: inset(0 calc(100% - 52px) 0 0 round 16px); } to { clip-path: inset(0 0 0 0 round 16px); } }
        @keyframes kspFade { from { opacity: 0; transform: translateX(-8px); } to { opacity: 1; transform: translateX(0); } }
        @keyframes kspDot { 0% { opacity: 0; transform: scale(0); } 70% { opacity: 1; transform: scale(1.5); } 100% { opacity: 1; transform: scale(1); } }
        @keyframes kspNudge { 0%, 100% { transform: scale(1); } 40% { transform: scale(1.09); } 70% { transform: scale(.97); } }
        .ksp-card { transform-origin: 26px 50%; animation: kspPop .45s cubic-bezier(.2,.8,.3,1) .35s both, kspReveal .7s cubic-bezier(.65,0,.35,1) 1.75s both; }
        .ksp-text { animation: kspFade .45s ease-out 2.1s both; }
        .ksp-dot { animation: kspDot .35s ease-out both; }
        .ksp-btn { animation: kspFade .45s ease-out 2.2s both, kspNudge .6s ease-in-out 2.9s 1; }
        @media (prefers-reduced-motion: reduce) { .ksp-card, .ksp-dot, .ksp-btn, .ksp-text { animation: none !important; } }
      `}</style>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) {
            // Swallow the "ghost" tap that phones send right after closing, so it never hits
            // the button underneath the close button (e.g. the language switch).
            const stop = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
            window.addEventListener("click", stop, true);
            setTimeout(() => window.removeEventListener("click", stop, true), 450);
          }
        }}
      >
        <DialogContent className="flex flex-col p-0 gap-0 border-0 max-w-none w-screen h-[100dvh] rounded-none sm:max-w-[420px] sm:h-[640px] sm:rounded-[24px] overflow-hidden">
          <DialogTitle className="sr-only">Kailash homes map</DialogTitle>
          {open && <Section compact />}
        </DialogContent>
      </Dialog>
    </>
  );
}

// Tiny map: two greyed OpenStreetMap tiles of Meerut (zoom 11) with every home as a dot on top.
function MiniDots({ homes }: { homes: Installation[] }) {
  const Z = 2048 * 256; // world size in pixels at zoom 11
  const px = (lng: number) => ((lng + 180) / 360) * Z;
  const py = (lat: number) => {
    const r = (lat * Math.PI) / 180;
    return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * Z;
  };
  const pts = homes.filter(nearCity).map((h) => ({ id: h.id, x: px(h.lng), y: py(h.lat) }));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const side = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 26;
  return (
    <svg viewBox={`${cx - side / 2} ${cy - side / 2} ${side} ${side}`} className="w-11 h-11 shrink-0 rounded-[11px] bg-[#EEF2F8]" aria-hidden="true">
      {[1465, 1466].map((tx) => (
        <image key={tx} href={`https://tile.openstreetmap.org/11/${tx}/851.png`} x={tx * 256} y={851 * 256} width={256} height={256} style={{ filter: "grayscale(1) contrast(.85) brightness(1.08)", opacity: 0.75 }} />
      ))}
      {pts.map((p, i) => (
        <circle
          key={p.id}
          className="ksp-dot"
          style={{ animationDelay: `${0.6 + Math.min(i, 120) * 0.009}s`, transformOrigin: `${p.x}px ${p.y}px` }}
          cx={p.x} cy={p.y} r={side / 52} fill="#133B76" stroke="#fff" strokeWidth={side / 160}
        />
      ))}
    </svg>
  );
}
