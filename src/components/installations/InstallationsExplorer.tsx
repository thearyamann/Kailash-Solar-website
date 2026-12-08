"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import logo from "@/assets/kailash-logo.png";
import type { Map as LMap, LayerGroup, Circle } from "leaflet";
import "leaflet/dist/leaflet.css";
import posthog from "posthog-js";
import { MAP_TEXT, detectMapLang, type MapLang, type MapText } from "./map-text";

// Begin downloading the map library immediately on the client, not after the first render.
const leafletReady = typeof window !== "undefined" ? import("leaflet") : null;
import { ArrowLeft, ArrowUpRight, Phone, X, Plus, Minus, Share2, Check, Search, LocateFixed, MapPin } from "lucide-react";
import {
  INSTALLATIONS,
  type Installation,
  type Region,
  subsidyFor,
  yearlySavingFor,
  panelsFor,
} from "@/data/installations";

const NAVY = "#133B76";
const YELLOW = "#FFC20E";
const ZONES: { region: Region; lat: number; lng: number; r: number; label: [number, number] }[] = [
  { region: "Meerut", lat: 28.985, lng: 77.705, r: 8200, label: [28.985, 77.789] },
  { region: "Modipuram", lat: 29.064, lng: 77.712, r: 4300, label: [29.064, 77.756] },
  { region: "Modinagar", lat: 28.834, lng: 77.578, r: 4600, label: [28.834, 77.626] },
];

const MARK = `<svg viewBox="0 0 60 56" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g stroke="#F7931E" stroke-width="3.6" stroke-linecap="round"><path d="M30 6.5v6"/><path d="M16.8 10.5l3.4 5"/><path d="M43.2 10.5l-3.4 5"/><path d="M7.5 21l6 3"/><path d="M52.5 21l-6 3"/><path d="M6 35.5l7-1.2"/></g><path d="M17.5 34.5a12.5 12.5 0 1 1 25 0z" fill="#F7931E"/><g fill="#1158B7"><path d="M22 36h15l-6.2 8H15.4z"/><path d="M39.5 36h16.5l-7.4 8H33.4z"/><path d="M12.6 47h15.6l-7.6 8.5H4.8z"/><path d="M31.6 47h16l-7.4 8.5H24z"/></g></svg>`;

// Demand tracking (PostHog). Only colony names / counts — never GPS or personal data.
function track(event: string, props: Record<string, unknown> = {}) {
  try {
    posthog.capture(event, { page: "our-installations", ...props });
  } catch {
    /* analytics must never break the map */
  }
}

// Privacy: markers are drawn ~80–120 m away from the real roof, deterministically per home.
function pos(i: Installation): [number, number] {
  let h = 0;
  for (const c of i.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = ((h % 360) * Math.PI) / 180;
  const r = 0.00075 + ((h >> 9) % 40) * 0.00001;
  return [i.lat + r * Math.sin(a), i.lng + r * Math.cos(a) * 1.14];
}

// Extra service coverage along NH334 between Meerut and Modinagar (Partapur side) — drawn, not labelled.
const CORRIDOR: { lat: number; lng: number; r: number }[] = [
  { lat: 28.937, lng: 77.67, r: 3600 },
  { lat: 28.9, lng: 77.64, r: 3300 },
  { lat: 28.866, lng: 77.608, r: 3200 },
];

const REGIONS: ("All" | Region)[] = ["All", "Meerut", "Modipuram", "Modinagar"];
const SIZES = [
  { key: "all", label: "All", test: (_: number) => true },
  { key: "2", label: "≤2 kW", test: (k: number) => k <= 2 },
  { key: "3", label: "3 kW", test: (k: number) => k === 3 },
  { key: "4", label: "4 kW", test: (k: number) => k === 4 },
  { key: "5", label: "5 kW+", test: (k: number) => k >= 5 },
] as const;

const TODAY = new Date("2026-12-08");
const isNew = (d: string) => (TODAY.getTime() - new Date(d).getTime()) / 86400000 <= 30;
let LOCALE = "en-IN";
const monthLabel = (d: string) => new Date(d).toLocaleDateString(LOCALE, { month: "short", year: "numeric" });
const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
const REGION_ZOOM = 13;
const AREA_ZOOM = 15;

export default function InstallationsExplorer() {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LMap | null>(null);
  const layerRef = useRef<LayerGroup | null>(null);
  const zoneRefs = useRef<Map<Region, Circle>>(new Map());
  const zonePane = useRef<HTMLElement | null>(null);
  const markersRef = useRef<Map<string, { m: import("leaflet").Marker; html: string; click?: () => void }>>(new Map());
  const pickRef = useRef<(i: Installation) => void>(() => {});
  const LRef = useRef<typeof import("leaflet") | null>(null);

  const [region, setRegion] = useState<"All" | Region>("All");
  const [size, setSize] = useState<(typeof SIZES)[number]["key"]>("all");
  const [selected, setSelected] = useState<Installation | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [zoom, setZoom] = useState(11);
  // Mobile sheet: 0 = collapsed (buttons only), 1 = normal (headline + filters), 2 = full list
  const [sheet, setSheet] = useState<0 | 1 | 2>(1);
  const sheetOpen = sheet === 2;
  const setSheetOpen = (v: boolean | ((o: boolean) => boolean)) => {
    const next = typeof v === "function" ? v(sheet === 2) : v;
    setSheet(next ? 2 : 1);
  };
  const touchY = useRef<number | null>(null);
  const [q, setQ] = useState("");
  const [qOpen, setQOpen] = useState(false);
  const lastMiss = useRef("");
  const [focus, setFocus] = useState<{ kind: "start" | "homes" | "first" | "far" | "off"; n: number; place: string; near?: string[]; nearest?: { area: string; km: number; n: number } } | null>(null);
  const meRef = useRef<import("leaflet").Marker | null>(null);
  const chooseAreaRef = useRef<(a: string) => void>(() => {});
  const [ready, setReady] = useState(false);
  const [lang, setLang] = useState<MapLang>("en");
  const t: MapText = MAP_TEXT[lang] as MapText;
  LOCALE = t.locale;
  useEffect(() => {
    const l = detectMapLang();
    setLang(l);
    document.documentElement.lang = l;
  }, []);
  const tier = zoom < REGION_ZOOM ? 0 : zoom < AREA_ZOOM ? 1 : 2;
  const density = tier === 1 ? 0 : Math.round(zoom * 2);
  const drawn = useRef(false);

  const visible = useMemo(() => {
    const t = SIZES.find((s) => s.key === size)!.test;
    return INSTALLATIONS.filter((i) => (region === "All" || i.region === region) && t(i.kw)).sort(
      (a, b) => b.installed.localeCompare(a.installed),
    );
  }, [region, size]);

  const stats = useMemo(() => {
    const kw = visible.reduce((s, i) => s + i.kw, 0);
    return {
      homes: visible.length,
      kw,
      subsidy: visible.reduce((s, i) => s + subsidyFor(i.kw), 0),
      saving: visible.reduce((s, i) => s + yearlySavingFor(i.kw), 0),
    };
  }, [visible]);

  // Init map once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = await (leafletReady ?? import("leaflet"));
      if (cancelled || !mapEl.current || mapRef.current) return;
      LRef.current = L;
      const map = L.map(mapEl.current, {
        zoomControl: false,
        attributionControl: false,
        minZoom: 10,
        maxZoom: 16.5,
        zoomSnap: 0,
        zoomDelta: 0.5,
        wheelPxPerZoomLevel: 110,
        wheelDebounceTime: 10,
        inertia: true,
        inertiaDeceleration: 2600,
        easeLinearity: 0.2,
        bounceAtZoomLimits: false,
        fadeAnimation: true,
        zoomAnimation: true,
        markerZoomAnimation: true,
      }).setView([28.97, 77.66], 11);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OSM</a>',
        maxZoom: 19,
        keepBuffer: 6,
        updateWhenZooming: false,
        className: "ks-tiles",
      }).addTo(map);
      const zp = map.createPane("zones");
      zp.style.zIndex = "350";
      zp.style.opacity = "0.16";
      zp.style.transition = "opacity .35s ease";
      zonePane.current = zp;
      const zoneStyle = { pane: "zones", radius: 0, stroke: false, fillColor: YELLOW, fillOpacity: 1, className: "ks-zone" };
      ZONES.forEach((z) => {
        const c = L.circle([z.lat, z.lng], { ...zoneStyle, radius: z.r }).addTo(map);
        c.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          if (map.getZoom() < REGION_ZOOM) map.flyToBounds(c.getBounds(), { paddingTopLeft: [window.innerWidth >= 1024 ? 440 : 20, 60], paddingBottomRight: [40, window.innerWidth < 1024 ? 280 : 40], duration: 1.0, easeLinearity: 0.2 });
        });
        zoneRefs.current.set(z.region, c);
      });
      CORRIDOR.forEach((z) => L.circle([z.lat, z.lng], { ...zoneStyle, radius: z.r, interactive: false }).addTo(map));
      L.control.attribution({ prefix: false, position: "bottomright" }).addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      map.on("zoomend", () => setZoom(map.getZoom()));
      map.on("dragstart", () => { if (window.innerWidth < 1024) setSheet(0); });
      const ro = new ResizeObserver(() => map.invalidateSize());
      ro.observe(mapEl.current);
      map.on("unload", () => ro.disconnect());
      map.on("click", () => clearSel());
      mapRef.current = map;
      fitZones(false);
      setZoom(map.getZoom());
      setReady(true);
      const id = new URLSearchParams(window.location.search).get("home");
      const hit = INSTALLATIONS.find((i) => i.id === id);
      if (hit) setTimeout(() => pick(hit), 50);
      const areaQ = new URLSearchParams(window.location.search).get("area");
      if (!hit && areaQ) setTimeout(() => chooseAreaRef.current(areaQ), 300);
      if (!hit && !areaQ) setTimeout(() => setFocus((f) => f ?? { kind: "start", n: 0, place: "" }), 1400);
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function fitZones(animate: boolean) {
    const map = mapRef.current;
    if (!map || !zoneRefs.current.size) return;
    let b: ReturnType<Circle["getBounds"]> | null = null;
    zoneRefs.current.forEach((c) => (b = b ? b.extend(c.getBounds()) : c.getBounds()));
    const wide = window.innerWidth >= 1024;
    const opts = {
      paddingTopLeft: [wide ? 440 : 12, wide ? 50 : 70] as [number, number],
      paddingBottomRight: [wide ? 170 : 120, wide ? 40 : 300] as [number, number],
    };
    if (animate) map.flyToBounds(b!, { ...opts, duration: 1.0, easeLinearity: 0.2 });
    else map.fitBounds(b!, { ...opts, animate: false });
  }

  function fit(list: Installation[], animate = true) {
    const L = LRef.current;
    const map = mapRef.current;
    if (!L || !map || !list.length) return;
    const b = L.latLngBounds(list.map((i) => [i.lat, i.lng] as [number, number]));
    const wide = window.innerWidth >= 1024;
    map.fitBounds(b, {
      paddingTopLeft: [wide ? 440 : 24, wide ? 40 : 90],
      paddingBottomRight: [wide ? 40 : 24, wide ? 40 : 330],
      maxZoom: 15,
      animate,
    });
  }

  // Re-fit when region changes
  useEffect(() => {
    if (!mapRef.current) return;
    const zc = region !== "All" ? zoneRefs.current.get(region) : null;
    if (zc) {
      const wide = window.innerWidth >= 1024;
      mapRef.current.flyToBounds(zc.getBounds(), {
        paddingTopLeft: [wide ? 440 : 16, wide ? 40 : 80],
        paddingBottomRight: [wide ? 40 : 16, wide ? 40 : 300],
        duration: 1.0,
        easeLinearity: 0.2,
      });
    } else fitZones(true);
    clearSel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [region]);

  // Draw markers — keyed diff: only add/remove/update what changed (no flicker)
  useEffect(() => {
    const L = LRef.current;
    const layer = layerRef.current;
    const map = mapRef.current;
    if (!L || !layer || !map) return;

    if (zonePane.current) zonePane.current.style.opacity = tier === 0 ? "0.16" : tier === 1 ? "0.07" : "0";

    type Want = { key: string; latlng: [number, number]; html: string; z?: number; onClick?: () => void };
    const want: Want[] = [];
    const first = !drawn.current;

    if (tier === 0) {
      declutter(visible, 5, 5).forEach((i, idx) => {
        want.push({
          key: "h:" + i.id,
          latlng: pos(i),
          z: Math.round((29.2 - i.lat) * 10000),
          html: `<span class="ks-mini${i.id === selected?.id ? " is-sel" : ""}" style="${first ? `animation-delay:${150 + idx * 14}ms` : "animation:none"}">${MARK}</span>`,
          onClick: () => {
            track("map_colony_tap", { colony: i.area, region: i.region, source: "map_logo" });
            flyArea(i.area, 14.2);
          },
        });
      });
      ZONES.forEach((z) => {
        const list = visible.filter((i) => i.region === z.region);
        if (!list.length) return;
        const kw = list.reduce((s, i) => s + i.kw, 0);
        const active = list.some((i) => i.id === hovered || i.id === selected?.id);
        want.push({
          key: "t:" + z.region,
          latlng: z.label,
          z: 500,
          html: `<div class="ks-tag${active ? " is-active" : ""}"><span class="ks-tag-name"><i>${MARK}</i>${t.region(z.region)}</span><span class="ks-tag-meta"><b>${list.length}</b> ${t.homesWord(list.length)}<em></em><span class="ks-tag-kw"><b>${kw}</b> kW</span></span></div>`,
          onClick: () => {
            track("map_region_tap", { region: z.region, source: "region_tag" });
            setRegion(z.region);
          },
        });
      });
    } else if (tier === 1) {
      const groups = new Map<string, Installation[]>();
      visible.forEach((i) => groups.set(i.area, [...(groups.get(i.area) || []), i]));
      groups.forEach((list, area) => {
        const lat = list.reduce((s, i) => s + i.lat, 0) / list.length;
        const lng = list.reduce((s, i) => s + i.lng, 0) / list.length;
        const active = list.some((i) => i.id === hovered || i.id === selected?.id);
        want.push({
          key: "a:" + area,
          latlng: [lat, lng],
          html: `<div class="ks-area${active ? " is-active" : ""}"><i class="ks-area-d">${MARK}</i><span class="ks-area-t">${area}</span><span class="ks-area-n">${list.length}</span></div>`,
          onClick: () => {
            track("map_colony_tap", { colony: area, region: list[0].region, homes: list.length, source: "area_tag" });
            map.flyToBounds(L.latLngBounds(list.map((i) => pos(i))), {
              maxZoom: 16,
              duration: 0.9,
              easeLinearity: 0.2,
              paddingTopLeft: [window.innerWidth >= 1024 ? 440 : 30, 80],
              paddingBottomRight: [40, window.innerWidth < 1024 ? 280 : 40],
            });
          },
        });
      });
    } else {
      (zoom >= 16.2 ? visible.map((i) => ({ i, n: 1 })) : declutterGroups(visible, 70, 30)).forEach(({ i }) => {
        const cls = ["ks-pin", i.id === selected?.id ? "is-selected" : "", i.id === hovered ? "is-hover" : ""].join(" ");
        want.push({
          key: "p:" + i.id,
          latlng: pos(i),
          z: i.id === selected?.id ? 1000 : 0,
          html: `<div class="${cls}"><i>${MARK}</i><span>${i.kw} kW</span></div>`,
          onClick: () => pickRef.current(i),
        });
      });
    }
    drawn.current = true;

    const live = markersRef.current;
    const keep = new Set(want.map((w) => w.key));
    live.forEach((v, k) => {
      if (!keep.has(k)) {
        layer.removeLayer(v.m);
        live.delete(k);
      }
    });
    want.forEach((w) => {
      const cur = live.get(w.key);
      if (cur) {
        if (cur.html !== w.html) {
          cur.m.setIcon(L.divIcon({ html: w.html, className: "ks-icon", iconSize: [0, 0] }));
          cur.html = w.html;
        }
        cur.m.setZIndexOffset(w.z || 0);
        cur.click = w.onClick;
        return;
      }
      const m = L.marker(w.latlng, { icon: L.divIcon({ html: w.html, className: "ks-icon", iconSize: [0, 0] }), zIndexOffset: w.z || 0 });
      const entry = { m, html: w.html, click: w.onClick };
      m.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        entry.click?.();
      });
      layer.addLayer(m);
      live.set(w.key, entry);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, visible, tier, density, selected, hovered, lang]);

  // Keep one marker per screen cell so marks never pile up; selected always kept.
  function declutter(list: Installation[], cw: number, ch: number) {
    return declutterGroups(list, cw, ch).map((g) => g.i);
  }

  // One marker per spot; every hidden neighbour is counted on the marker that covers it.
  function declutterGroups(list: Installation[], cw: number, ch: number) {
    const map = mapRef.current;
    if (!map) return list.map((i) => ({ i, n: 1 }));
    const z = map.getZoom();
    const kept: { x: number; y: number; g: { i: Installation; n: number } }[] = [];
    const ordered = selected && list.some((x) => x.id === selected.id) ? [selected, ...list.filter((i) => i.id !== selected.id)] : list;
    for (const i of ordered) {
      const p = map.project([i.lat, i.lng], z);
      const hit = kept.find((k) => Math.abs(k.x - p.x) < cw && Math.abs(k.y - p.y) < ch);
      if (hit) {
        hit.g.n++;
        continue;
      }
      kept.push({ x: p.x, y: p.y, g: { i, n: 1 } });
    }
    return kept.map((k) => k.g);
  }

  const AREAS = useMemo(() => {
    const m = new Map<string, { area: string; region: Region; n: number; lat: number; lng: number }>();
    INSTALLATIONS.forEach((i) => {
      const a = m.get(i.area) || { area: i.area, region: i.region, n: 0, lat: 0, lng: 0 };
      a.n++;
      a.lat += i.lat;
      a.lng += i.lng;
      m.set(i.area, a);
    });
    return Array.from(m.values()).map((a) => ({ ...a, lat: a.lat / a.n, lng: a.lng / a.n })).sort((a, b) => b.n - a.n);
  }, []);

  function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
    return Math.hypot((a.lat - b.lat) * 110.6, (a.lng - b.lng) * 97.4);
  }

  function chooseArea(area: string, source = "search") {
    const a = AREAS.find((x) => x.area === area);
    if (!a) return;
    track("map_colony_select", { colony: area, region: a.region, homes: a.n, source, query: source === "search" ? q.trim() : undefined });
    setQ(area);
    setQOpen(false);
    clearSel();
    if (region !== "All" && region !== a.region) setRegion("All");
    const near = AREAS.filter((x) => x.area !== area && km(x, a) < 3.5).slice(0, 3).map((x) => x.area);
    setFocus({ kind: "homes", n: a.n, place: t.placeIn(area), near });
    setTimeout(() => flyArea(area, 15.4), region !== "All" && region !== a.region ? 350 : 0);
    if (window.innerWidth < 1024) setSheet(0);
  }

  chooseAreaRef.current = (a: string) => {
    const hitA = AREAS.find((x) => x.area.toLowerCase() === a.toLowerCase());
    if (hitA) chooseArea(hitA.area, "link");
  };

  function locateMe() {
    if (!navigator.geolocation) { setFocus({ kind: "off", n: 0, place: "" }); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const L = LRef.current, map = mapRef.current;
        if (!L || !map) return;
        const me = { lat: p.coords.latitude, lng: p.coords.longitude };
        meRef.current?.remove();
        meRef.current = L.marker([me.lat, me.lng], {
          icon: L.divIcon({ html: '<span class="ks-me"></span>', className: "ks-icon", iconSize: [0, 0] }),
          interactive: false,
          zIndexOffset: 2000,
        }).addTo(map);
        const n = INSTALLATIONS.filter((i) => km(i, me) <= 2).length;
        const near = AREAS.filter((a) => km(a, me) < 3).slice(0, 3).map((a) => a.area);
        const nearestA = AREAS.map((a) => ({ a, d: km(a, me) })).sort((x, y) => x.d - y.d)[0];
        track("map_near_me", { result: n ? "homes" : nearestA && nearestA.d < 25 ? "first" : "far", homes_within_2km: n, nearest_colony: nearestA?.a.area, nearest_km: nearestA ? Math.round(nearestA.d) : undefined });
        if (n) setFocus({ kind: "homes", n, place: t.placeNear, near });
        else if (nearestA && nearestA.d < 25) setFocus({ kind: "first", n: 0, place: "", nearest: { area: nearestA.a.area, km: Math.round(nearestA.d * 10) / 10, n: nearestA.a.n } });
        else setFocus({ kind: "far", n: 0, place: "" });
        clearSel();
        if (window.innerWidth < 1024) setSheet(0);
        map.flyTo([me.lat, me.lng], n ? 14.6 : 13, { duration: 1, easeLinearity: 0.2 });
      },
      () => { track("map_near_me", { result: "location_off" }); setFocus({ kind: "off", n: 0, place: "" }); if (window.innerWidth < 1024) setSheet(0); },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 },
    );
  }

  function flyArea(area: string, maxZoom: number) {
    const L = LRef.current, map = mapRef.current;
    if (!L || !map) return;
    const list = visible.filter((i) => i.area === area);
    if (!list.length) return;
    const wide = window.innerWidth >= 1024;
    map.flyToBounds(L.latLngBounds(list.map((i) => pos(i))).pad(0.6), {
      maxZoom,
      duration: 0.95,
      easeLinearity: 0.2,
      paddingTopLeft: [wide ? 440 : 30, 80],
      paddingBottomRight: [40, wide ? 40 : 280],
    });
  }

  function pick(i: Installation, source = "map") {
    track("map_home_open", { colony: i.area, region: i.region, kw: i.kw, source });
    setSelected(i);
    { const q = new URLSearchParams(window.location.search); q.set("home", i.id); window.history.replaceState(null, "", `?${q}`); }
    setSheetOpen(false);
    const map = mapRef.current;
    if (!map) return;
    const z = Math.max(map.getZoom(), 15);
    const mobile = window.innerWidth < 1024;
    const pt = map.project(pos(i), z);
    const target = map.unproject(mobile ? pt.add([0, 150]) : pt.subtract([300, 0]), z);
    map.flyTo(target, z, { duration: 0.95, easeLinearity: 0.2 });
  }

  pickRef.current = pick;

  function clearSel() {
    setSelected(null);
    const q = new URLSearchParams(window.location.search);
    if (q.has("home")) {
      q.delete("home");
      const rest = q.toString();
      window.history.replaceState(null, "", rest ? `?${rest}` : window.location.pathname);
    }
  }

  const zoomBy = (d: number) => mapRef.current?.setZoom((mapRef.current?.getZoom() || 11) + d);

  const matches = q.trim()
    ? AREAS.filter((a) => a.area.toLowerCase().includes(q.trim().toLowerCase()) || a.region.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 6)
    : AREAS.slice(0, 6);

  // Log searches that find no colony (where people want solar but we have no installs yet)
  useEffect(() => {
    const term = q.trim();
    if (term.length < 3 || matches.length > 0) return;
    const t = setTimeout(() => {
      if (lastMiss.current === term.toLowerCase()) return;
      lastMiss.current = term.toLowerCase();
      track("map_search_no_result", { query: term.slice(0, 40) });
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const SearchBox = (
    <div className="relative">
      <div className="flex gap-2">
        <label className="ks-search min-w-0 flex-1">
          <Search className="h-4 w-4 shrink-0 text-[#8790A2]" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setQOpen(true);
            }}
            onFocus={() => {
              setQOpen(true);
              if (window.innerWidth < 1024) setSheet(1);
            }}
            onBlur={() => setTimeout(() => setQOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && matches[0]) chooseArea(matches[0].area, "search");
            }}
            placeholder={t.search}
            aria-label={t.search}
            enterKeyHint="search"
          />
          {q && (
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => { setQ(""); setFocus(null); }} aria-label="Clear" className="text-[#8790A2]">
              <X className="h-4 w-4" />
            </button>
          )}
        </label>
        <button onClick={locateMe} className="ks-near" aria-label="Show homes near me">
          <LocateFixed className="h-4 w-4" /> <span>{t.nearMe}</span>
        </button>
      </div>
      {qOpen && matches.length > 0 && (
        <ul className="ks-suggest">
          {matches.map((a) => (
            <li key={a.area}>
              <button onMouseDown={(e) => e.preventDefault()} onClick={() => chooseArea(a.area, "search")}>
                <MapPin className="h-4 w-4 shrink-0 text-[#133B76]" />
                <span className="min-w-0 flex-1 truncate text-left"><b>{a.area}</b> <em>{a.region}</em></span>
                <span className="ks-suggest-n">{t.nHomes(a.n)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {qOpen && q.trim() && matches.length === 0 && (
        <div className="ks-suggest px-4 py-3 text-[13px] text-[#6B7486]">{t.noResult} <Link href="/book-visit" onClick={() => track("map_book_click", { from: "search_no_result", query: q.trim().slice(0, 40) })} className="font-bold text-[#133B76]">{t.bookAVisit}</Link></div>
      )}
    </div>
  );

  const Filters = (
    <div className="space-y-3">
      <div className="ks-seg" role="tablist" aria-label="Region">
        {REGIONS.map((r) => (
          <button
            key={r}
            role="tab"
            aria-selected={region === r}
            onClick={() => { track("map_region_tab", { region: r }); setRegion(r); }}
            className={region === r ? "is-on" : ""}
          >
            {t.region(r)}
          </button>
        ))}
      </div>
      <div className="flex gap-1 rounded-[14px] bg-[#EDF0F4] p-1">
        {SIZES.map((s) => (
          <button
            key={s.key}
            onClick={() => setSize(s.key)}
            className={`ks-chip ${size === s.key ? "is-on" : ""}`}
          >
            {s.key === "all" ? t.sizeAll : s.label}
          </button>
        ))}
      </div>
    </div>
  );

  const Stats = (
    <dl className="grid grid-cols-3">
      <div className="py-4 pr-3">
        <dt className="ks-label">{t.homes}</dt>
        <dd className="ks-num">{stats.homes}</dd>
      </div>
      <div className="py-4 px-3">
        <dt className="ks-label">{t.capacity}</dt>
        <dd className="ks-num">
          {stats.kw}
          <small> kW</small>
        </dd>
      </div>
      <div className="py-4 pl-3">
        <dt className="ks-label">{t.savedYr}</dt>
        <dd className="ks-num">
          {(stats.saving / 100000).toFixed(1)}
          <small> L</small>
        </dd>
      </div>
    </dl>
  );

  const List = (
    <ul className="divide-y divide-[#EEF0F4]">
      {visible.map((i) => (
        <li key={i.id}>
          <button
            onClick={() => pick(i, "list")}
            onMouseEnter={() => setHovered(i.id)}
            onMouseLeave={() => setHovered(null)}
            className={`ks-row ${selected?.id === i.id ? "is-on" : ""}`}
          >
            <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#F4F6F9]">
              <Image src={i.photo} alt="" fill sizes="48px" className="object-cover" />
            </span>
            <span className="min-w-0 flex-1 text-left">
              <span className="flex items-center gap-2">
                <span className="truncate font-semibold text-[15px] text-[#0B1B33]">{i.area}</span>
                {isNew(i.installed) && <span className="ks-new">{t.isNew}</span>}
              </span>
              <span className="block text-[13px] text-[#6B7486]">
                {t.region(i.region)} · {monthLabel(i.installed)}
              </span>
            </span>
            <span className="ks-kw">{i.kw} kW</span>
          </button>
        </li>
      ))}
      {!visible.length && (
        <li className="py-10 text-center text-sm text-[#6B7486]">{t.noFilter}</li>
      )}
    </ul>
  );

  return (
    <div className="ks-root fixed inset-0 bg-[#F4F6F9] text-[#0B1B33]">
      {/* Desktop side panel */}
      <aside className="ks-panel hidden lg:flex absolute left-4 top-4 bottom-4 z-[700] w-[400px] flex-col overflow-hidden">
        <div className="px-7 pt-6">
          <div className="flex items-center justify-between">
            <Link href="/" aria-label="Kailash Solar home">
              <Image src={logo} alt="Kailash Solar" height={40} className="h-10 w-auto" priority />
            </Link>
            <Link href="/" className="ks-back" aria-label="Back to website">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </div>
          <p className="mt-9 ks-live"><i /> {t.live}</p>
          <h1 className="mt-3 font-montserrat text-[27px] leading-[1.15] font-extrabold tracking-[-0.025em] text-[#0B1B33]">
            {t.h1a}
            <br />
            <span className="text-[#F7931E]">{t.h1b}</span>
          </h1>
          <p className="mt-3 text-[14.5px] leading-relaxed text-[#6B7486]">
            {t.intro(INSTALLATIONS.length)}
          </p>
          <div className="mt-6">{Stats}</div>
          <div className="mt-5">{SearchBox}</div>
          <div className="mt-3">{Filters}</div>
        </div>
        <div className="mt-4 flex-1 overflow-y-auto px-4 pb-4">{List}</div>
        <div className="border-t px-6 py-4">
          <Link href="/book-visit" onClick={() => track("map_book_click", { from: "panel" })} className="ks-cta w-full">
            {t.book} <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </aside>

      {/* Map */}
      <div className="absolute inset-0">
        <div ref={mapEl} className="absolute inset-0 ks-map" />

        {/* Mobile top bar */}
        <div className="lg:hidden absolute left-3 right-3 top-3 z-[500] flex items-center gap-2">
          <Link href="/" aria-label="Back" className="ks-round">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="flex-1 rounded-full bg-white/95 px-4 py-2.5 backdrop-blur">
            <p className="text-[13px] font-semibold leading-tight">
              <span className="text-[#133B76]">{t.topBar(stats.homes, stats.kw)[0]}</span> <span className="text-[#6B7A93]">{t.topBar(stats.homes, stats.kw)[1]}</span>{" "}
              <span className="text-[#133B76]">{t.topBar(stats.homes, stats.kw)[2]}</span>
            </p>
          </div>
        </div>

        {focus && !selected && (
          <div className={`ks-focus ks-enter ${sheet === 2 ? "ks-focus-hide" : ""}`} key={focus.kind + focus.place}>
            <button onClick={() => setFocus(null)} aria-label="Close" className="ks-focus-x"><X className="h-3.5 w-3.5" /></button>
            {focus.kind === "homes" && (
              <div className="flex items-center gap-3">
                <div className="ks-focus-n"><b>{focus.n}</b><span>{t.homesWord(focus.n)}</span></div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-bold leading-snug text-[#0B1B33]">{lang === "hi" ? <><span className="text-[#133B76]">{focus.place}</span> {t.homesIn(focus.place)[1]}</> : <>{t.homesIn(focus.place)[0]} <span className="text-[#133B76]">{focus.place}</span></>}</p>
                  {focus.near && focus.near.length > 0 && <p className="mt-0.5 truncate text-[12px] text-[#6B7486]">{t.nearby} {focus.near.join(" · ")}</p>}
                </div>
                <Link href="/book-visit" onClick={() => track("map_book_click", { from: "colony_card", place: focus.place })} className="ks-focus-cta">{t.book}</Link>
              </div>
            )}
            {focus.kind === "first" && focus.nearest && (
              <div>
                <div className="flex items-center gap-3">
                  <div className="ks-focus-n" dangerouslySetInnerHTML={{ __html: `<i class="ks-focus-mark">${MARK}</i>` }} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-bold leading-snug text-[#0B1B33]">{t.beFirst}</p>
                    <p className="mt-0.5 text-[12px] text-[#6B7486]">
                      {t.nearest} <b className="font-semibold text-[#0B1B33]">{focus.nearest.area}</b> · {focus.nearest.km} km · {t.nHomes(focus.nearest.n)}
                    </p>
                  </div>
                </div>
                <div className="mt-2.5 flex gap-2">
                  <button onClick={() => chooseArea(focus.nearest!.area, "nearest_from_near_me")} className="ks-focus-ghost flex-1">{t.show(focus.nearest.area)}</button>
                  <Link href="/book-visit" onClick={() => track("map_book_click", { from: "be_first_card", nearest_colony: focus.nearest?.area })} className="ks-focus-cta flex-1 justify-center">{t.book}</Link>
                </div>
              </div>
            )}
            {focus.kind === "far" && (
              <div className="flex items-center gap-3">
                <div className="ks-focus-n"><MapPin className="h-5 w-5 text-[#133B76]" /></div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-bold leading-snug text-[#0B1B33]">{t.farTitle}</p>
                  <p className="mt-0.5 text-[12px] text-[#6B7486]">{t.farSub}</p>
                </div>
                <Link href="/book-visit" onClick={() => track("map_book_click", { from: "far_card" })} className="ks-focus-cta">{t.book}</Link>
              </div>
            )}
            {(focus.kind === "off" || focus.kind === "start") && (
              <div>
                <div className="flex items-center gap-3">
                  <div className="ks-focus-n">
                    {focus.kind === "start" ? <MapPin className="h-5 w-5 text-[#133B76]" /> : <LocateFixed className="h-5 w-5 text-[#8790A2]" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-bold leading-snug text-[#0B1B33]">
                      {focus.kind === "start" ? t.startTitle : t.offTitle}
                    </p>
                    <p className="mt-0.5 text-[12px] text-[#6B7486]">
                      {focus.kind === "start" ? t.startSub : t.offSub}
                    </p>
                  </div>
                  {focus.kind === "start" && (
                    <button onClick={locateMe} className="ks-focus-cta" aria-label="Use my location">
                      <LocateFixed className="mr-1.5 h-3.5 w-3.5" /> {t.nearMe}
                    </button>
                  )}
                </div>
                <div className="ks-focus-chips">
                  {AREAS.slice(0, 6).map((a) => (
                    <button key={a.area} onClick={() => chooseArea(a.area, focus.kind === "off" ? "chip_location_off" : "chip_start")}>{a.area}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Zoom + legend (desktop) */}
        <div className={`ks-zoombox absolute right-3 z-[500] flex flex-col overflow-hidden rounded-2xl bg-white lg:right-4 lg:top-4 ${focus && !selected ? "hidden lg:flex" : "top-[68px]"}`}>
          <button onClick={() => zoomBy(1)} className="ks-zoom" aria-label="Zoom in"><Plus className="h-4 w-4" /></button>
          <button onClick={() => zoomBy(-1)} className="ks-zoom" aria-label="Zoom out"><Minus className="h-4 w-4" /></button>
        </div>
        <div className="absolute left-[432px] top-4 z-[500] hidden lg:flex items-center gap-4 rounded-full bg-white/95 px-4 py-2 text-[12px] font-medium text-[#3D4F6B] backdrop-blur">
          <span className="flex items-center gap-1.5"><i className="ks-lg-zone" /> {t.legendArea}</span>
          <span className="flex items-center gap-1.5"><i className="ks-lg-mark" dangerouslySetInnerHTML={{ __html: MARK }} /> {t.legendHome}</span>
         
        </div>



        {/* Selected card — desktop floating */}
        {selected && (
          <div className="hidden lg:block absolute left-[432px] bottom-4 z-[600] w-[360px] ks-enter">
            <InstallCard i={selected} onClose={clearSel} t={t} />
          </div>
        )}

        {/* Mobile bottom sheet */}
        <div className="lg:hidden absolute inset-x-0 bottom-0 z-[600]">
          {selected ? (
            <div className="px-3 pb-3 ks-enter">
              <InstallCard i={selected} onClose={clearSel} t={t} />
            </div>
          ) : (
            <div
              className="ks-sheet"
              style={{ paddingBottom: "max(14px, env(safe-area-inset-bottom))" }}
              onTouchStart={(e) => (touchY.current = e.touches[0].clientY)}
              onTouchEnd={(e) => {
                if (touchY.current == null) return;
                const dy = e.changedTouches[0].clientY - touchY.current;
                touchY.current = null;
                const inList = (e.target as HTMLElement).closest(".ks-sheet-list");
                if (inList && sheet === 2 && (inList as HTMLElement).scrollTop > 0) return;
                if (dy > 40) setSheet((s0) => (s0 > 0 ? ((s0 - 1) as 0 | 1) : 0));
                else if (dy < -40) setSheet((s0) => (s0 < 2 ? ((s0 + 1) as 1 | 2) : 2));
              }}
            >
              <button
                onClick={() => setSheet((s0) => (s0 === 0 ? 1 : 0))}
                className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-[#D5DAE3]"
                aria-label={sheet === 0 ? "Show more" : "Show less"}
              />
              <div className={`ks-fold ${sheet >= 1 ? "is-open" : ""}`}>
                <div className="ks-fold-in px-5">
                  <p className="ks-live"><i /> {t.live}</p>
                  <h1 className="mt-2 font-montserrat text-[21px] leading-[1.15] font-extrabold tracking-[-0.02em] text-[#0B1B33]">
                    {t.h1a} <span className="whitespace-nowrap text-[#F7931E]">{t.h1b}</span>
                  </h1>
                  <div className="mt-3.5">{SearchBox}</div>
                  <div className="mt-3">{Filters}</div>
                </div>
              </div>
              <div className={`ks-sheet-list overflow-y-auto overscroll-contain px-2 transition-[max-height,margin] duration-300 ease-out ${sheet === 2 ? "mt-3 max-h-[42vh]" : "max-h-0"}`}>
                {List}
              </div>
              <div className={`flex gap-2 px-5 ${sheet === 0 ? "mt-0" : "mt-4"}`}>
                <button onClick={() => setSheet(sheet === 2 ? 1 : 2)} className="ks-ghost flex-1">
                  {sheet === 2 ? t.showMap : t.seeAll(visible.length)}
                </button>
                <Link href="/book-visit" onClick={() => track("map_book_click", { from: "phone_sheet" })} className="ks-cta flex-1">{t.book}</Link>
              </div>
            </div>
          )}
        </div>
      </div>

      <style jsx global>{`
        .ks-root { font-feature-settings: "tnum" 1; }
        .ks-map { background: #F4F5F7; }
        .ks-panel { background: rgba(255,255,255,.97); border-radius: 28px; backdrop-filter: blur(12px); }
        .ks-tiles { filter: grayscale(.55) saturate(.9) contrast(1.08) brightness(1.01); }
        .ks-map .leaflet-control-attribution { background: rgba(255,255,255,.8); font-size: 10px; border-radius: 6px 0 0 0; }
        .leaflet-container { font-family: var(--font-inter), sans-serif; }
        .leaflet-bar, .leaflet-control { box-shadow: none !important; }
        .ks-icon { background: none; }

        .ks-eyebrow { font-size: 11px; letter-spacing: .14em; text-transform: uppercase; font-weight: 700; color: ${NAVY}; }
        .ks-back { background: #F4F6F9; height: 36px; width: 36px; border-radius: 999px; display: grid; place-items: center; color: #566074; transition: all .15s; }
        .ks-back:hover { color: ${NAVY}; }
        .ks-live { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; color: #566074; }
        .ks-live i { width: 8px; height: 8px; border-radius: 999px; background: ${YELLOW}; }
        @keyframes ks-blink { 50% { outline-color: rgba(255,194,14,.05); } }
        .ks-line { position: relative; white-space: nowrap; }
        .ks-line::after { content: ""; position: absolute; left: 0; right: 4px; bottom: -4px; height: 3px; border-radius: 3px; background: ${YELLOW}; }
        .ks-underline { background: linear-gradient(transparent 62%, ${YELLOW} 62%, ${YELLOW} 92%, transparent 92%); padding: 0 2px; }
        .ks-label { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #8790A2; font-weight: 600; }
        .ks-num { font-family: var(--font-montserrat), sans-serif; font-weight: 800; font-size: 26px; letter-spacing: -.02em; color: ${NAVY}; line-height: 1.1; margin-top: 4px; }
        .ks-num small { font-size: 14px; font-weight: 700; color: #8790A2; }

        .ks-seg { display: grid; grid-template-columns: repeat(4, 1fr); background: #EDF0F4; border-radius: 12px; padding: 3px; }
        .ks-seg button { font-size: 13px; font-weight: 600; color: #566074; padding: 8px 0; border-radius: 9px; transition: background .2s, color .2s; }
        .ks-seg button.is-on { background: ${NAVY}; color: #fff; }
        .ks-chip { border: 0; flex: 1; background: transparent !important; white-space: nowrap; font-size: 13px; font-weight: 600; color: #3E4859; padding: 7px 0; border-radius: 999px; background: #fff; transition: all .15s; }
        .ks-chip:hover { filter: brightness(.97); }
        .ks-chip.is-on { background: #fff !important; color: ${NAVY}; font-weight: 800; }

        .ks-row { width: 100%; display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 12px; transition: background .15s; }
        .ks-row:hover { background: #F6F7FA; }
        .ks-row.is-on { background: #F4F6F9; }
        .ks-kw { font-family: var(--font-montserrat), sans-serif; font-weight: 800; font-size: 13px; color: ${NAVY}; background: #F4F6F9; padding: 4px 9px; border-radius: 8px; }
        .ks-new { font-size: 10px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: #fff; background: ${YELLOW}; padding: 2px 6px; border-radius: 5px; }

        .ks-cta { display: inline-flex; align-items: center; justify-content: center; gap: 8px; background: ${NAVY}; color: #fff; font-weight: 700; font-size: 15px; height: 48px; padding: 0 20px; border-radius: 14px; transition: background .15s, transform .1s; }
        .ks-cta:hover { background: #0f3060; }
        .ks-cta:active { transform: scale(.98); }
        .ks-ghost { background: #F4F6F9 !important; height: 48px; border-radius: 14px; font-weight: 700; font-size: 15px; color: #0B1B33; background: #fff; }
        .ks-round { background: #fff; height: 44px; width: 44px; border-radius: 999px; display: grid; place-items: center; background: rgba(255,255,255,.95); color: #0B1B33; }
        .ks-zoom { height: 40px; width: 40px; display: grid; place-items: center; color: #0B1B33; }
        .ks-zoom:hover { background: #F6F7FA; }
        .ks-dot { width: 9px; height: 9px; border-radius: 999px; display: inline-block; }

        .ks-sheet { background: #fff; border-radius: 22px 22px 0 0; padding-top: 10px; touch-action: pan-y; }
        .ks-fold { display: grid; grid-template-rows: 0fr; transition: grid-template-rows .32s cubic-bezier(.2,.8,.2,1), opacity .25s; opacity: 0; }
        .ks-fold.is-open { grid-template-rows: 1fr; opacity: 1; }
        .ks-fold-in { overflow: hidden; min-height: 0; }

        /* Coverage zones + name tags */
        .ks-zone { cursor: pointer; transition: fill-opacity .25s, stroke-opacity .25s; animation: ks-fadein .9s ease-out both; }
        .ks-lg-zone { width: 13px; height: 13px; border-radius: 999px; background: rgba(255,194,14,.35); display: inline-block; }
        .ks-dot-new { background: ${YELLOW}; position: relative; }
        .ks-dot-new::after { content: ""; position: absolute; inset: -4px; border-radius: 999px; background: rgba(255,194,14,.3); z-index: -1; }
        .ks-tag { position: absolute; transform: translate(8px, -50%); display: flex; flex-direction: column; align-items: flex-start; gap: 1px; background: #fff; color: #0B1B33; padding: 7px 12px; border-radius: 12px; white-space: nowrap; cursor: pointer; animation: ks-tagin .5s .35s cubic-bezier(.2,.8,.2,1) both; transition: transform .2s, border-color .2s; }
        .ks-tag:hover, .ks-tag.is-active { transform: translate(11px, -50%); }
        .ks-tag-name { display: flex; align-items: center; gap: 6px; font: 800 13.5px var(--font-montserrat), sans-serif; color: ${NAVY}; }
        .ks-tag-name i { width: 16px; height: 15px; display: block; }
        .ks-tag-meta { display: flex; align-items: center; gap: 6px; font: 500 11.5px var(--font-inter), sans-serif; color: #6B7486; }
        .ks-tag-meta b { color: ${NAVY}; font-weight: 800; }
        .ks-tag-meta em { width: 3px; height: 3px; border-radius: 9px; background: #C5CCD8; }
        .ks-mini { position: absolute; width: 22px; height: 21px; margin: -10.5px 0 0 -11px; display: block; cursor: pointer; transition: transform .2s cubic-bezier(.2,.8,.2,1); animation: ks-markin .7s cubic-bezier(.22,.9,.3,1) both; }
        .ks-mini:hover, .ks-mini.is-sel { transform: scale(1.25); }
        .ks-mini svg, .ks-pin i svg, .ks-tag-name i svg, .ks-area-d svg { position: relative; display: block; width: 100%; height: 100%; }

        .ks-tag-kw { display: inline-flex; gap: 3px; }
        @media (max-width: 1023px) {
          .ks-tag { padding: 5px 9px; border-radius: 10px; }
        .ks-tag-name { display: flex; align-items: center; gap: 6px; font: 800 13.5px var(--font-montserrat), sans-serif; color: ${NAVY}; }
        .ks-tag-name i { width: 16px; height: 15px; display: block; }
          .ks-tag-meta { font-size: 10.5px; }
          .ks-tag-meta em, .ks-tag-kw { display: none; }
        }
        @keyframes ks-tagin { from { opacity: 0; transform: translate(20px, -50%); } to { opacity: 1; transform: translate(8px, -50%); } }
        @keyframes ks-popin { from { transform: scale(0); } to { transform: scale(1); } }
        @keyframes ks-markin { from { opacity: 0; transform: translateY(4px) scale(.9); } to { opacity: 1; transform: none; } }
        @keyframes ks-fadein { from { opacity: 0; } to { opacity: 1; } }

        /* Region bubbles */
        .ks-reg { position: absolute; transform: translate(-50%, -50%); display: flex; flex-direction: column; align-items: center; cursor: pointer; }
        .ks-reg-c { display: grid; place-items: center; border-radius: 999px; background: ${NAVY}; color: ${YELLOW}; font: 800 18px var(--font-montserrat), sans-serif; transition: transform .25s cubic-bezier(.2,.8,.2,1), outline-width .25s; }
        .ks-reg:hover .ks-reg-c, .ks-reg.is-active .ks-reg-c { transform: scale(1.08); }
        .ks-reg-t { margin-top: 8px; display: flex; gap: 6px; align-items: baseline; background: #fff; border-radius: 999px; padding: 3px 10px; font: 700 12.5px var(--font-inter), sans-serif; color: #0B1B33; white-space: nowrap; }
        .ks-reg-t b { font-weight: 700; color: ${NAVY}; }

        /* Area pills */
        .ks-area { position: absolute; transform: translate(-50%, -50%); display: flex; align-items: center; gap: 7px; background: #fff; border-radius: 999px; padding: 5px 6px 5px 9px; white-space: nowrap; cursor: pointer; transition: transform .2s, border-color .2s; }
        .ks-area:hover, .ks-area.is-active { transform: translate(-50%, -50%) scale(1.04); }
        .ks-area-d { width: 16px; height: 15px; display: block; position: relative; }

        .ks-area-t { font: 600 12.5px var(--font-inter), sans-serif; color: #0B1B33; }
        .ks-area-n { font: 800 11px var(--font-montserrat), sans-serif; color: #fff; background: ${NAVY}; border-radius: 999px; padding: 2px 7px; }

        /* Home dots */
        .ks-pin { position: absolute; transform: translate(-14px, -50%); display: flex; align-items: center; gap: 6px; cursor: pointer; }
        .ks-pin i { position: relative; width: 28px; height: 26px; flex: none; display: block; transition: transform .2s cubic-bezier(.2,.8,.2,1); }
        .ks-pin span { font: 600 12px var(--font-inter), sans-serif; color: #0B1B33; background: #fff; padding: 3px 8px; border-radius: 8px; white-space: nowrap; }

        .ks-pin:hover i, .ks-pin.is-hover i { transform: scale(1.2); }
        .ks-pin.is-selected i { transform: scale(1.35); }
        .ks-pin.is-selected span { background: ${NAVY}; color: #fff; }
        @keyframes ks-pulse { 0% { transform: scale(.8); opacity: .8; } 100% { transform: scale(2.2); opacity: 0; } }

        .ks-lg-mark { width: 16px; height: 15px; display: inline-block; position: relative; }
        .ks-lg-mark svg { width: 100%; height: 100%; display: block; position: relative; }

        .ks-search { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 14px; border-radius: 999px; background: #EDF0F4; transition: background .15s; }
        .ks-search:focus-within { background: #E6EAF0; }
        .ks-search input { flex: 1; min-width: 0; background: transparent; outline: none; font-size: 16px; line-height: 1; color: #0B1B33; }
        .ks-search input::placeholder { color: #8790A2; }
        .ks-near { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 40px; padding: 0 14px; border-radius: 999px; background: ${NAVY}; color: #fff; font-weight: 700; font-size: 13px; white-space: nowrap; transition: transform .1s, background .15s; }
        .ks-near:hover { background: #0F3060; }
        .ks-near:active { transform: scale(.97); }
        .ks-suggest { position: absolute; left: 0; right: 0; top: 46px; z-index: 20; background: #fff; border-radius: 16px; padding: 6px; outline: 1px solid #E8ECF2; }
        .ks-suggest button { width: 100%; display: flex; align-items: center; gap: 10px; padding: 10px 10px; border-radius: 10px; font-size: 14px; color: #0B1B33; }
        .ks-suggest button:hover { background: #F4F6F9; }
        .ks-suggest em { font-style: normal; color: #8790A2; font-size: 12.5px; margin-left: 4px; }
        .ks-suggest-n { font-size: 12px; font-weight: 700; color: ${NAVY}; }
        .ks-focus { position: absolute; z-index: 650; left: 12px; right: 12px; top: 64px; background: #fff; border-radius: 18px; padding: 10px; }
        .ks-focus-n { flex: none; width: 48px; height: 48px; border-radius: 12px; background: #F4F6F9; display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1; }
        .ks-focus-n b { font: 800 19px var(--font-montserrat), sans-serif; color: ${NAVY}; }
        .ks-focus-n span { margin-top: 3px; font: 600 9.5px var(--font-inter), sans-serif; color: #6B7486; text-transform: uppercase; letter-spacing: .06em; }
        .ks-focus-x { position: absolute; top: -8px; right: -8px; width: 24px; height: 24px; border-radius: 999px; background: #EDF0F4; display: grid; place-items: center; color: #6B7486; }
        @media (min-width: 1024px) { .ks-focus { left: 432px; right: auto; top: 64px; max-width: 460px; } }
        .ks-focus-cta { flex: none; height: 34px; padding: 0 14px; display: inline-flex; align-items: center; border-radius: 999px; background: ${NAVY}; color: #fff; font-weight: 700; font-size: 12.5px; white-space: nowrap; }
        .ks-me { position: absolute; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 999px; background: ${NAVY}; }
        .ks-me::after { content: ""; position: absolute; inset: -10px; border-radius: 999px; background: rgba(19,59,118,.18); animation: ks-pulse 2s ease-out infinite; }
        .leaflet-control-attribution { background: transparent !important; font-size: 8.5px !important; opacity: .45; padding: 0 4px !important; }
        .leaflet-control-attribution a { color: #6B7486 !important; }
        .ks-focus-ghost { height: 34px; padding: 0 12px; border-radius: 999px; background: #EDF0F4; color: ${NAVY}; font-weight: 700; font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .ks-focus-mark { display: block; width: 26px; height: 24px; }
        .ks-focus-mark svg { width: 100%; height: 100%; display: block; }
        .ks-focus-chips { margin-top: 10px; display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
        .ks-focus-chips::-webkit-scrollbar { display: none; }
        .ks-focus-chips button { flex: none; height: 32px; padding: 0 12px; border-radius: 999px; background: #EDF0F4; color: #0B1B33; font-weight: 600; font-size: 12.5px; white-space: nowrap; }
        .ks-focus-chips button:active { background: #E2E7EE; }
        @media (max-width: 1023px) { .ks-focus-hide { display: none; } }
        .ks-enter { animation: ks-in .28s cubic-bezier(.2,.8,.2,1); }
        @keyframes ks-in { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { scrollbar-width: none; }
        @media (prefers-reduced-motion: reduce) { .ks-pin.is-new::after, .ks-enter { animation: none; } }
      `}</style>
    </div>
  );
}

function InstallCard({ i, onClose, t }: { i: Installation; onClose: () => void; t: MapText }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const q = new URLSearchParams(window.location.search);
    q.set("home", i.id);
    const url = `${window.location.origin}/our-installations?${q}`;
    const text = `${i.kw} kW rooftop solar installed by Kailash Solar in ${i.area}`;
    try {
      if (navigator.share) await navigator.share({ title: "Kailash Solar", text, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }
    } catch {}
  }
  return (
    <article className="overflow-hidden rounded-[22px] bg-white">
      <div className="relative aspect-[16/9] bg-[#F4F6F9]">
        <Image src={i.photo} alt={`${i.kw} kW rooftop solar in ${i.area}`} fill sizes="360px" className="object-cover" />
        <div className="absolute left-3 top-3 flex gap-1.5">
          <span className="rounded-lg bg-[#FFC20E] px-2.5 py-1 font-montserrat text-[13px] font-extrabold text-white">
            {i.kw} kW
          </span>
          {isNew(i.installed) && (
            <span className="rounded-lg bg-white px-2 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#133B76]">
              {t.isNew}
            </span>
          )}
        </div>
        <div className="absolute right-3 top-3 flex gap-1.5">
          <button onClick={share} aria-label="Share this home" className="grid h-9 w-9 place-items-center rounded-full bg-white/95 text-[#0B1B33]">
            {copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
          </button>
          <button onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full bg-white/95 text-[#0B1B33]">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="p-5">
        <p className="text-[12px] font-semibold uppercase tracking-[.1em] text-[#8790A2]">
          {t.region(i.region)} · {t.onGrid}
        </p>
        <h2 className="mt-1 font-montserrat text-[22px] font-extrabold leading-tight tracking-[-0.01em]">
          {t.cardTitle(i.kw, i.area)}
        </h2>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 pt-4">
          <Fact k={t.installed} v={monthLabel(i.installed)} />
          <Fact k={t.panels} v={`${panelsFor(i.kw)} × 545 W`} />
          <Fact k={t.saves} v={`${inr(yearlySavingFor(i.kw))}${t.perYr}`} />
          <Fact k={t.subsidy} v={inr(subsidyFor(i.kw))} accent />
        </dl>
        <div className="mt-5 flex gap-2">
          <Link href="/book-visit" onClick={() => track("map_book_click", { from: "home_card", colony: i.area, kw: i.kw })} className="ks-cta flex-1 !h-12 !text-[14px]">
            {t.getThis(i.area.split(" ")[0])} <ArrowUpRight className="h-4 w-4" />
          </Link>
          <a href="tel:+918999999654" aria-label="Call Kailash Solar" className="grid h-12 w-12 place-items-center rounded-[14px] text-[#0B1B33]">
            <Phone className="h-5 w-5" />
          </a>
        </div>
      </div>
    </article>
  );
}

function Fact({ k, v, accent }: { k: string; v: string; accent?: boolean }) {
  return (
    <div>
      <dt className="text-[12px] text-[#8790A2]">{k}</dt>
      <dd className={`mt-0.5 text-[15px] font-bold text-[#0B1B33]`}>{v}</dd>
    </div>
  );
}
