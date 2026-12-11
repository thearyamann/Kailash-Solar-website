// Installed homes shown on the homepage map (and /our-installations).
// REAL DATA from the PM Surya Ghar vendor export (11 Dec 2026): only homes with an installation date.
// Privacy: no names, phones or house numbers. Each home is placed at a random spot near its AREA centre
// (not its roof). Villages not found on the map (Mahapa, Mameypur, Gagol) sit around their nearest known
// area. Not shown: homes not installed yet, and Modinagar / Noida / Muradnagar (owner: Meerut + Modipuram only).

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

export const IS_SAMPLE = false;

const HOMES: [string, Region, number, number, number, string][] = [
  ["Jain Nagar", "Meerut", 28.9746, 77.68271, 10, "2026-06-22"],
  ["Ganga Nagar", "Meerut", 28.99946, 77.75136, 3, "2026-06-24"],
  ["Rohta Road", "Meerut", 28.99208, 77.64644, 3, "2026-07-07"],
  ["Jwala Nagar", "Meerut", 28.97025, 77.67774, 3, "2026-07-10"],
  ["Rohta Road", "Meerut", 28.99462, 77.65014, 3, "2026-07-10"],
  ["Pallavpuram", "Modipuram", 29.05297, 77.71079, 3, "2026-07-13"],
  ["Ajanta Colony", "Meerut", 28.9614, 77.74364, 5, "2026-07-13"],
  ["Kanker Khera", "Meerut", 29.02291, 77.68339, 3, "2026-07-13"],
  ["Patel Nagar", "Meerut", 28.98455, 77.70045, 3, "2026-07-13"],
  ["Jagriti Vihar", "Meerut", 28.96996, 77.73516, 3, "2026-07-13"],
  ["Ganga Nagar", "Meerut", 29.00063, 77.74919, 3, "2026-07-15"],
  ["Ganga Nagar", "Meerut", 28.99948, 77.75301, 5, "2026-07-15"],
  ["Ganga Nagar", "Meerut", 29.00279, 77.75972, 3, "2026-07-21"],
  ["Ganga Nagar", "Meerut", 29.0045, 77.76068, 4, "2026-07-21"],
  ["Ganga Nagar", "Meerut", 28.99691, 77.76123, 5, "2026-08-03"],
  ["Kanker Khera", "Meerut", 29.02711, 77.67984, 3, "2026-08-04"],
  ["Kanker Khera", "Meerut", 29.02495, 77.68839, 3, "2026-08-04"],
  ["Siwal Khas", "Meerut", 28.93862, 77.52584, 3, "2026-08-04"],
  ["Meerut Cantt", "Meerut", 29.00418, 77.69361, 3, "2026-08-04"],
  ["Mawana Road", "Meerut", 29.00557, 77.74608, 6, "2026-08-07"],
  ["Kanker Khera", "Meerut", 29.02369, 77.68168, 5, "2026-08-21"],
  ["Mawana Road", "Meerut", 29.0031, 77.74484, 3, "2026-08-21"],
  ["Mawana Road", "Meerut", 29.0066, 77.7473, 3, "2026-08-21"],
  ["Mahapa", "Meerut", 28.93809, 77.53475, 3, "2026-08-21"],
  ["Kanker Khera", "Meerut", 29.02192, 77.69374, 3.75, "2026-08-21"],
  ["Baghpat Road", "Meerut", 28.97161, 77.64654, 3, "2026-08-21"],
  ["Brahmpuri", "Meerut", 28.96977, 77.69739, 3, "2026-08-24"],
  ["Garh Road", "Meerut", 28.97206, 77.71832, 3, "2026-08-29"],
  ["Shastri Nagar", "Meerut", 28.95791, 77.7371, 3, "2026-08-29"],
  ["Meerut Cantt", "Meerut", 29.00291, 77.69539, 3, "2026-09-12"],
  ["Mameypur", "Meerut", 29.00978, 77.772, 3, "2026-09-19"],
  ["Sarvodaya Colony", "Meerut", 28.98705, 77.73521, 5, "2026-09-19"],
  ["Rohta Road", "Meerut", 28.98737, 77.65364, 5, "2026-09-19"],
  ["Kanker Khera", "Meerut", 29.02007, 77.69457, 3, "2026-09-19"],
  ["Meerut Cantt", "Meerut", 29.00918, 77.68961, 3, "2026-09-19"],
  ["Gandhi Nagar", "Meerut", 28.9772, 77.71885, 3, "2026-09-30"],
  ["Partapur", "Meerut", 28.91766, 77.64455, 5, "2026-10-01"],
  ["Shastri Nagar", "Meerut", 28.9534, 77.73733, 3, "2026-10-06"],
  ["Sarvodaya Colony", "Meerut", 28.98526, 77.73654, 4, "2026-10-08"],
  ["Ganga Nagar", "Meerut", 29.00032, 77.75582, 3, "2026-10-10"],
  ["Rohta Road", "Meerut", 28.99436, 77.65699, 3, "2026-10-15"],
  ["Kanker Khera", "Meerut", 29.02652, 77.68748, 5, "2026-10-26"],
  ["Rohta Road", "Meerut", 28.99193, 77.65959, 3, "2026-10-26"],
  ["Fazalpur", "Meerut", 28.98985, 77.66751, 3, "2026-10-26"],
  ["Rohta Road", "Meerut", 28.99362, 77.65892, 3, "2026-10-28"],
  ["Gagol", "Meerut", 28.90411, 77.6378, 3, "2026-10-29"],
  ["Shastri Nagar", "Meerut", 28.95425, 77.73618, 10, "2026-11-03"],
  ["Kanker Khera", "Meerut", 29.02818, 77.69449, 4, "2026-11-03"],
  ["Meerut Cantt", "Meerut", 29.0087, 77.69503, 5, "2026-11-17"],
  ["Delhi Road", "Meerut", 28.97751, 77.69222, 3, "2026-11-19"],
  ["Meerut Cantt", "Meerut", 29.00478, 77.69506, 3, "2026-11-19"],
  ["Rohta Road", "Meerut", 28.98681, 77.65558, 3, "2026-11-21"],
  ["Shradhapuri", "Meerut", 29.03323, 77.6846, 3, "2026-12-02"],
  ["Rohta Road", "Meerut", 28.9882, 77.65714, 4, "2026-12-02"],
  ["Lisari", "Meerut", 28.93959, 77.6977, 3, "2026-12-03"],
  ["Ganga Nagar", "Meerut", 28.99924, 77.75197, 4, "2026-12-05"],
  ["Kanker Khera", "Meerut", 29.02153, 77.69045, 5, "2026-12-05"],
  ["Mawana Road", "Meerut", 29.00708, 77.74174, 3, "2026-12-08"],
];

export const INSTALLATIONS: Installation[] = HOMES.map(([area, region, lat, lng, kw, installed], k) => ({
  id: `h${k + 1}`,
  area,
  region,
  lat,
  lng,
  kw,
  installed,
  photo: "/opt/installation.webp",
  type: "On-grid",
}));

// Homes whose installation is still in progress (no installation date yet in the vendor export).
// Shown on the homepage map as "Installing now", never counted as installed.
export type Upcoming = { id: string; area: string; region: Region; lat: number; lng: number; kw: number };
const UPCOMING_ROWS: [string, Region, number, number, number][] = [
  ["Rohta Road", "Meerut", 28.98925, 77.64536, 3],
  ["Pallavpuram", "Modipuram", 29.04977, 77.7121, 4],
  ["Prabhat Nagar", "Meerut", 28.96373, 77.70742, 3],
  ["Pallavpuram", "Modipuram", 29.04942, 77.71346, 8.8],
  ["Vedvyaspuri", "Meerut", 28.9558, 77.74086, 5],
  ["Abdullapur", "Meerut", 29.0222, 77.75864, 3],
  ["Meerut Cantt", "Meerut", 29.01155, 77.69374, 5],
  ["Brahmpuri", "Meerut", 28.96912, 77.69601, 3],
];
export const UPCOMING: Upcoming[] = UPCOMING_ROWS.map(([area, region, lat, lng, kw], k) => ({ id: `u${k + 1}`, area, region, lat, lng, kw }));

// DEMO ONLY: 104 made-up homes in colonies that have no real home yet (owner asked for a fuller demo map).
// Shown only on localhost (development) or with the ?preview key — never to normal visitors.
const DEMO_ROWS: [string, Region, number, number, number][] = [
  ["Saket", "Meerut", 28.99169, 77.72479, 3],
  ["Saket", "Meerut", 28.98932, 77.72952, 3],
  ["Saket", "Meerut", 28.99142, 77.72652, 3],
  ["Saket", "Meerut", 28.98699, 77.72251, 4],
  ["Saket", "Meerut", 28.98861, 77.73052, 3],
  ["Saket", "Meerut", 28.99234, 77.72404, 5],
  ["Saket", "Meerut", 28.98782, 77.73003, 3],
  ["Civil Lines", "Meerut", 28.99861, 77.70958, 4],
  ["Civil Lines", "Meerut", 28.99321, 77.70934, 3],
  ["Civil Lines", "Meerut", 28.99718, 77.71136, 3],
  ["Civil Lines", "Meerut", 28.99646, 77.71394, 5],
  ["Civil Lines", "Meerut", 28.99419, 77.70773, 6],
  ["Civil Lines", "Meerut", 28.99779, 77.70901, 3],
  ["Shatabdi Nagar", "Meerut", 28.94577, 77.69065, 3],
  ["Shatabdi Nagar", "Meerut", 28.95099, 77.68184, 3],
  ["Shatabdi Nagar", "Meerut", 28.94585, 77.68297, 4],
  ["Shatabdi Nagar", "Meerut", 28.94939, 77.67752, 3],
  ["Shatabdi Nagar", "Meerut", 28.94501, 77.68868, 5],
  ["Shatabdi Nagar", "Meerut", 28.95147, 77.68351, 3],
  ["Shatabdi Nagar", "Meerut", 28.94352, 77.68961, 4],
  ["Shatabdi Nagar", "Meerut", 28.94491, 77.68768, 3],
  ["Abu Lane", "Meerut", 29.00118, 77.70749, 3],
  ["Abu Lane", "Meerut", 29.00147, 77.70658, 5],
  ["Abu Lane", "Meerut", 28.99942, 77.70798, 6],
  ["Abu Lane", "Meerut", 29.00016, 77.70645, 3],
  ["Lalkurti", "Meerut", 29.00344, 77.69515, 3],
  ["Lalkurti", "Meerut", 29.00073, 77.69768, 3],
  ["Lalkurti", "Meerut", 29.00545, 77.69378, 4],
  ["Lalkurti", "Meerut", 29.00436, 77.69304, 3],
  ["Pandav Nagar", "Meerut", 28.99938, 77.68487, 5],
  ["Pandav Nagar", "Meerut", 29.00012, 77.68722, 3],
  ["Pandav Nagar", "Meerut", 28.99771, 77.69198, 4],
  ["Pandav Nagar", "Meerut", 28.99653, 77.69124, 3],
  ["Defence Colony", "Meerut", 28.99483, 77.68160, 3],
  ["Defence Colony", "Meerut", 28.99709, 77.68200, 5],
  ["Defence Colony", "Meerut", 28.99758, 77.67996, 6],
  ["Defence Colony", "Meerut", 28.99459, 77.68326, 3],
  ["Defence Colony", "Meerut", 28.99329, 77.68253, 3],
  ["Begum Bagh", "Meerut", 28.98117, 77.71726, 3],
  ["Begum Bagh", "Meerut", 28.97985, 77.71738, 4],
  ["Begum Bagh", "Meerut", 28.98261, 77.71424, 3],
  ["Begum Bagh", "Meerut", 28.97913, 77.71612, 5],
  ["Garh Road", "Meerut", 28.97707, 77.73994, 3],
  ["Garh Road", "Meerut", 28.97672, 77.73991, 4],
  ["Garh Road", "Meerut", 28.97016, 77.73677, 3],
  ["Garh Road", "Meerut", 28.97112, 77.73996, 3],
  ["Garh Road", "Meerut", 28.97347, 77.73759, 5],
  ["Garh Road", "Meerut", 28.97415, 77.73877, 6],
  ["Sainik Vihar", "Meerut", 28.95533, 77.71939, 3],
  ["Sainik Vihar", "Meerut", 28.94951, 77.71756, 3],
  ["Sainik Vihar", "Meerut", 28.95217, 77.71613, 3],
  ["Sainik Vihar", "Meerut", 28.95480, 77.72143, 4],
  ["Medical College", "Meerut", 29.00406, 77.72772, 3],
  ["Medical College", "Meerut", 29.00709, 77.72397, 5],
  ["Medical College", "Meerut", 29.00120, 77.72628, 3],
  ["Medical College", "Meerut", 29.00259, 77.72870, 4],
  ["Medical College", "Meerut", 29.00541, 77.72726, 3],
  ["Ansal Town", "Meerut", 28.99960, 77.76405, 3],
  ["Ansal Town", "Meerut", 28.99948, 77.75566, 5],
  ["Ansal Town", "Meerut", 28.99932, 77.75833, 6],
  ["Ansal Town", "Meerut", 29.00148, 77.75524, 3],
  ["Ansal Town", "Meerut", 28.99986, 77.75571, 3],
  ["Rakshapuram", "Meerut", 28.93521, 77.66524, 3],
  ["Rakshapuram", "Meerut", 28.94073, 77.66543, 4],
  ["Rakshapuram", "Meerut", 28.93827, 77.66682, 3],
  ["Rakshapuram", "Meerut", 28.93615, 77.66568, 5],
  ["Shradhapuri", "Meerut", 29.03264, 77.68379, 3],
  ["Shradhapuri", "Meerut", 29.03567, 77.68664, 4],
  ["Shradhapuri", "Meerut", 29.03260, 77.68972, 3],
  ["Shradhapuri", "Meerut", 29.03356, 77.68913, 3],
  ["Shradhapuri", "Meerut", 29.03355, 77.68203, 5],
  ["Shradhapuri", "Meerut", 29.03112, 77.68770, 6],
  ["Jai Bheem Nagar", "Meerut", 28.97218, 77.73156, 3],
  ["Jai Bheem Nagar", "Meerut", 28.96847, 77.73025, 3],
  ["Jai Bheem Nagar", "Meerut", 28.96951, 77.73023, 3],
  ["Thapar Nagar", "Meerut", 28.97893, 77.70524, 4],
  ["Thapar Nagar", "Meerut", 28.97659, 77.70813, 3],
  ["Thapar Nagar", "Meerut", 28.97973, 77.70903, 5],
  ["Pallavpuram Phase 2", "Modipuram", 29.06483, 77.70855, 3],
  ["Pallavpuram Phase 2", "Modipuram", 29.06574, 77.71270, 4],
  ["Pallavpuram Phase 2", "Modipuram", 29.06295, 77.70641, 3],
  ["Pallavpuram Phase 2", "Modipuram", 29.06265, 77.70675, 3],
  ["Pallavpuram Phase 2", "Modipuram", 29.06247, 77.70788, 5],
  ["Pallavpuram Phase 2", "Modipuram", 29.06417, 77.70766, 6],
  ["Pallavpuram Phase 2", "Modipuram", 29.06243, 77.71035, 3],
  ["Pallavpuram Phase 2", "Modipuram", 29.06335, 77.70635, 3],
  ["Modipuram", "Modipuram", 29.06930, 77.71634, 3],
  ["Modipuram", "Modipuram", 29.06268, 77.70867, 4],
  ["Modipuram", "Modipuram", 29.06177, 77.70832, 3],
  ["Modipuram", "Modipuram", 29.06401, 77.71334, 5],
  ["Modipuram", "Modipuram", 29.06810, 77.71207, 3],
  ["Modipuram", "Modipuram", 29.05997, 77.71170, 4],
  ["Modipuram", "Modipuram", 29.06669, 77.71641, 3],
  ["Roorkee Road", "Modipuram", 29.04716, 77.70060, 3],
  ["Roorkee Road", "Modipuram", 29.04638, 77.70154, 5],
  ["Roorkee Road", "Modipuram", 29.05040, 77.70094, 6],
  ["Roorkee Road", "Modipuram", 29.04875, 77.70602, 3],
  ["Akshardham", "Modipuram", 29.05190, 77.69765, 3],
  ["Akshardham", "Modipuram", 29.05049, 77.69878, 3],
  ["Akshardham", "Modipuram", 29.05029, 77.70068, 4],
  ["Saket", "Meerut", 28.99210, 77.72310, 4],
  ["Civil Lines", "Meerut", 28.99780, 77.71540, 3],
  ["Ansal Town", "Meerut", 29.00450, 77.76350, 5],
  ["Modipuram", "Modipuram", 29.06980, 77.71720, 3],
];
export const DEMO_HOMES: Upcoming[] = DEMO_ROWS.map(([area, region, lat, lng, kw], k) => ({ id: `d${k + 1}`, area, region, lat, lng, kw }));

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
