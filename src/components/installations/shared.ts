import type { Installation } from "@/data/installations";

export const NAVY = "#133B76";
export const YELLOW = "#FFC20E";

// Kailash logo symbol (sun + panels) used as the home marker.
export const MARK = `<svg viewBox="0 0 60 56" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g stroke="#F7931E" stroke-width="3.6" stroke-linecap="round"><path d="M30 6.5v6"/><path d="M16.8 10.5l3.4 5"/><path d="M43.2 10.5l-3.4 5"/><path d="M7.5 21l6 3"/><path d="M52.5 21l-6 3"/><path d="M6 35.5l7-1.2"/></g><path d="M17.5 34.5a12.5 12.5 0 1 1 25 0z" fill="#F7931E"/><g fill="#1158B7"><path d="M22 36h15l-6.2 8H15.4z"/><path d="M39.5 36h16.5l-7.4 8H33.4z"/><path d="M12.6 47h15.6l-7.6 8.5H4.8z"/><path d="M31.6 47h16l-7.4 8.5H24z"/></g></svg>`;

// Privacy: markers are drawn ~80–120 m away from the real roof, deterministically per home.
export function pos(i: Installation): [number, number] {
  let h = 0;
  for (const c of i.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = ((h % 360) * Math.PI) / 180;
  const r = 0.00075 + ((h >> 9) % 40) * 0.00001;
  return [i.lat + r * Math.sin(a), i.lng + r * Math.cos(a) * 1.14];
}

// The map stays behind this key until the real install list replaces the sample data.
export const MAP_PREVIEW_KEY = "ks-map-8d2f";
