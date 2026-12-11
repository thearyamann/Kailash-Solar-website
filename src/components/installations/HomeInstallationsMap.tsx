"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as LMap, LayerGroup } from "leaflet";
import "leaflet/dist/leaflet.css";
import { ArrowUpRight, Minus, Plus, X } from "lucide-react";
import { BookVisitModal } from "@/components/BookVisitModal";
import { INSTALLATIONS, UPCOMING, DEMO_HOMES, IS_SAMPLE, type Installation, yearlySavingFor } from "@/data/installations";
import { MAP_PREVIEW_KEY, pos } from "./shared";

// Homepage trust section: a small, clean map of installed homes.
// Leaflet loads only when the section comes near the screen, so the homepage stays fast.

const MIN_ZOOM = 10;
const MAX_ZOOM = 14; // above 14 the street map shows hospital/shop icons, so we stop here

const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
const monthLabel = (d: string) => new Date(d).toLocaleDateString("en-IN", { month: "short", year: "numeric" });

type Colony = { area: string; lat: number; lng: number; n: number };

// All Kailash homes: installed + installation in progress (those have no install month).
const REAL_HOMES: Installation[] = [
  ...INSTALLATIONS,
  ...UPCOMING.map((u) => ({ ...u, installed: "", photo: "", type: "On-grid" as const })),
];
const WITH_DEMO: Installation[] = [...REAL_HOMES, ...DEMO_HOMES.map((u) => ({ ...u, installed: "", photo: "", type: "On-grid" as const }))];

// "Areas we serve": 50 light rings in colonies without a real home yet. Not homes, never counted.
const SERVE_SPOTS = DEMO_HOMES.filter((_, i) => i % 2 === 0).slice(0, 50);

// Demo homes only on localhost or with the preview key, never for normal visitors.
function demoOn() {
  // DEMO BRANCH ONLY (demo-170-homes): always show the demo homes on this preview deployment.
  return true;
  if (typeof window === "undefined") return false;
  return process.env.NODE_ENV === "development" || new URLSearchParams(window.location.search).get("preview") === MAP_PREVIEW_KEY;
}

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

function Section() {
  const [HOMES, setHomes] = useState<Installation[]>(REAL_HOMES);
  const [demo, setDemo] = useState(false);
  useEffect(() => { if (demoOn()) { setHomes(WITH_DEMO); setDemo(true); } }, []);
  const [serveSpot, setServeSpot] = useState<string | null>(null);
  const CITY_HOMES = useMemo(() => HOMES.filter(nearCity), [HOMES]);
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
        dragging: !touch, // on phones the page scrolls; use +/- and chips instead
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
    if (!demo) {
      SERVE_SPOTS.forEach((sp) => {
        const ring = L.circleMarker([sp.lat, sp.lng], { renderer, radius: r, color: "#133B76", weight: 1.5, opacity: 0.55, fillColor: "#FFFFFF", fillOpacity: 1 });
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
  }, [ready, zoom, selected, HOMES, demo]);

  const pickColony = (c: Colony | null) => {
    setSelected(null);
    setColony(c?.area ?? null);
    const map = mapRef.current;
    const L = LRef.current;
    if (!map || !L) return;
    if (!c) map.flyToBounds(L.latLngBounds(CITY_HOMES.map(pos)), { padding: [28, 28], duration: 0.8 });
    else map.flyTo([c.lat, c.lng], 13.5, { duration: 0.8 });
  };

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
              {stats.homes}+ families across Meerut and Modipuram chose Kailash Solar. Tap your colony to see your neighbours who already save with us.
            </p>
            <dl className="grid grid-cols-3 gap-3 mb-6 md:mb-8">
              {[
                { k: "Homes", v: `${stats.homes}+` },
                { k: "Capacity", v: `${Math.round(stats.kw)} kW` },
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

          <div className="relative h-[420px] md:h-[540px] rounded-[28px] overflow-hidden bg-[#F7F8FA] isolate">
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

            {!demo && !selected && !serveSpot && (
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
        </div>
      </div>

      <style jsx global>{`
        .ksh-tiles { filter: grayscale(1) contrast(.82) brightness(1.12); opacity: .5; }
        #installed-homes .leaflet-container { background: #F7F8FA; }
        .ksh-chip { flex: 1 1 auto; text-align: center; white-space: nowrap; height: 36px; padding: 0 14px; border-radius: 999px; background: #F4F6F9; color: #334155; font-size: 14px; font-weight: 600; transition: background .15s ease, color .15s ease; }
        .ksh-chip:hover { background: #E9EDF3; }
        .ksh-chip.on { background: #133B76; color: #fff; }
        #installed-homes .leaflet-control-attribution { background: rgba(255,255,255,.7); font-size: 9px; padding: 0 6px; border-top-left-radius: 8px; }
      `}</style>
    </section>
  );
}
