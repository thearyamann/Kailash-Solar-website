// Installed homes shown on /our-installations.
// SAMPLE DATA ONLY: areas, sizes and dates are placeholders until the owner
// sends the real install list. Coordinates are colony-level (never a house).

export type Region = "Meerut" | "Modipuram" | "Modinagar";

export type Installation = {
  id: string;
  area: string;
  region: Region;
  lat: number;
  lng: number;
  kw: number;
  installed: string; // YYYY-MM-DD
  photo: string;
  type: "On-grid";
};

export const IS_SAMPLE = true;

// ~90 sample homes spread over real colony areas (placeholder until the real list arrives).
const COLONIES: { area: string; region: Region; lat: number; lng: number; n: number }[] = [
  { area: "Ganganagar", region: "Meerut", lat: 29.0205, lng: 77.6935, n: 7 },
  { area: "Shastri Nagar", region: "Meerut", lat: 28.9645, lng: 77.7225, n: 7 },
  { area: "Jagriti Vihar", region: "Meerut", lat: 28.9905, lng: 77.7345, n: 5 },
  { area: "Saket", region: "Meerut", lat: 28.986, lng: 77.7005, n: 4 },
  { area: "Shatabdi Nagar", region: "Meerut", lat: 28.9435, lng: 77.6905, n: 5 },
  { area: "Kanker Khera", region: "Meerut", lat: 29.013, lng: 77.672, n: 4 },
  { area: "Rajendra Nagar", region: "Meerut", lat: 28.975, lng: 77.712, n: 4 },
  { area: "Pandav Nagar", region: "Meerut", lat: 28.996, lng: 77.69, n: 3 },
  { area: "Defence Colony", region: "Meerut", lat: 28.991, lng: 77.684, n: 3 },
  { area: "Garh Road", region: "Meerut", lat: 28.973, lng: 77.738, n: 4 },
  { area: "Medical College Area", region: "Meerut", lat: 29.004, lng: 77.727, n: 3 },
  { area: "Brahmpuri", region: "Meerut", lat: 28.978, lng: 77.688, n: 3 },
  { area: "Prabhat Nagar", region: "Meerut", lat: 28.963, lng: 77.705, n: 3 },
  { area: "Sainik Vihar", region: "Meerut", lat: 28.952, lng: 77.72, n: 2 },
  { area: "Pallavpuram Phase 1", region: "Modipuram", lat: 29.056, lng: 77.714, n: 6 },
  { area: "Pallavpuram Phase 2", region: "Modipuram", lat: 29.0625, lng: 77.7095, n: 6 },
  { area: "Modipuram", region: "Modipuram", lat: 29.0715, lng: 77.713, n: 5 },
  { area: "Roorkee Road", region: "Modipuram", lat: 29.048, lng: 77.704, n: 3 },
  { area: "Govindpuri", region: "Modinagar", lat: 28.833, lng: 77.5715, n: 4 },
  { area: "Modinagar City", region: "Modinagar", lat: 28.836, lng: 77.58, n: 4 },
  { area: "Gandhi Nagar", region: "Modinagar", lat: 28.828, lng: 77.585, n: 2 },
  { area: "Niwari Road", region: "Modinagar", lat: 28.842, lng: 77.574, n: 2 },
];

const PHOTOS = [
  "/opt/ganganagar.webp",
  "/opt/installation.webp",
  "/opt/happy-customer-1.webp",
  "/opt/happy-customer-2.webp",
  "/opt/happy-customer-3.webp",
  "/opt/happy-customer-5.webp",
  "/opt/happy-customer-6.webp",
  "/opt/solarpanel.webp",
  "/opt/solarpanelbest.webp",
  "/opt/panel.webp",
];
const SIZES_KW = [3, 3, 3, 2, 4, 3, 5, 4, 3, 6, 2, 3, 4, 5, 3];

function rng(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSample(): Installation[] {
  const rand = rng(42);
  const out: Installation[] = [];
  const start = new Date("2025-03-01").getTime();
  const end = new Date("2026-12-06").getTime();
  let k = 0;
  COLONIES.forEach((c) => {
    for (let j = 0; j < c.n; j++, k++) {
      const d = new Date(start + rand() * (end - start)).toISOString().slice(0, 10);
      out.push({
        id: `h${k + 1}`,
        area: c.area,
        region: c.region,
        lat: +(c.lat + (rand() - 0.5) * 0.007).toFixed(5),
        lng: +(c.lng + (rand() - 0.5) * 0.008).toFixed(5),
        kw: SIZES_KW[k % SIZES_KW.length],
        installed: d,
        photo: PHOTOS[k % PHOTOS.length],
        type: "On-grid",
      });
    }
  });
  return out;
}

export const INSTALLATIONS: Installation[] = buildSample();

// Indicative figures used on the card (central + UP state subsidy, ~1,400 units/kW/year at ₹6.5).
export function subsidyFor(kw: number): number {
  const central = kw >= 3 ? 78000 : kw * 30000;
  const state = Math.min(kw, 2) * 15000;
  return central + state;
}

export function yearlySavingFor(kw: number): number {
  return Math.round((kw * 1400 * 6.5) / 100) * 100;
}

export function panelsFor(kw: number): number {
  return Math.ceil((kw * 1000) / 545);
}
