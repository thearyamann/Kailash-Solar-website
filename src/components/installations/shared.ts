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

// Areas the owner does not serve (same circles as the Meta ad exclusions). km radius.
export const BLOCKED_AREAS: { lat: number; lng: number; km: number }[] = [
  { lat: 28.93795, lng: 77.69943, km: 1 }, // Lisari village
  { lat: 28.97081, lng: 77.70654, km: 1 }, // Lisari Gate
  { lat: 28.97467, lng: 77.69635, km: 1 }, // Kabari Bazaar
  { lat: 28.9849, lng: 77.6972, km: 1.5 }, // Jali Kothi / Kesarganj / Nadir Ali
  { lat: 28.97603, lng: 77.66865, km: 1 }, // Kishanpura
  { lat: 28.92675, lng: 77.72446, km: 1 }, // Jahidpur
  { lat: 28.92898, lng: 77.74092, km: 1 }, // Ghosipur
  { lat: 28.9712, lng: 77.6659, km: 1 }, // Baghpat Road strip
  { lat: 28.968, lng: 77.637, km: 1.5 },
];

export const kmBetween = (aLat: number, aLng: number, bLat: number, bLng: number) =>
  Math.hypot((aLat - bLat) * 111, (aLng - bLng) * 111 * Math.cos((aLat * Math.PI) / 180));

// Even grid of spots over Meerut city (7.5 km) and Modipuram (3 km), ~0.9 km apart.
export function serviceGrid(): { lat: number; lng: number }[] {
  const out: { lat: number; lng: number }[] = [];
  const dLat = 0.0082, dLng = 0.0094;
  let row = 0;
  for (let lat = 28.915; lat <= 29.085; lat += dLat, row++) {
    for (let lng = 77.62 + (row % 2 ? dLng / 2 : 0); lng <= 77.79; lng += dLng) {
      const inCity = kmBetween(lat, lng, 28.985, 77.705) <= 7.5;
      const inModi = kmBetween(lat, lng, 29.06, 77.712) <= 3;
      if (!inCity && !inModi) continue;
      if (BLOCKED_AREAS.some((b) => kmBetween(lat, lng, b.lat, b.lng) < b.km + 0.2)) continue;
      // small fixed jitter so the grid looks natural, not mechanical
      const h = Math.sin(lat * 12.9898 + lng * 78.233) * 43758.5453;
      const j = h - Math.floor(h);
      out.push({ lat: +(lat + (j - 0.5) * dLat * 0.45).toFixed(5), lng: +(lng + ((j * 7) % 1 - 0.5) * dLng * 0.45).toFixed(5) });
    }
  }
  return out;
}
