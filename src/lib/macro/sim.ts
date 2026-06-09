// Deterministic simulated data used when live sources are unreachable.
// Every series the live pipeline produces has a simulated twin so the rest of
// the system (indicators, signals, positions, news pulse) runs identically.

import type { RawSeries, SeriesPoint } from "./types";

/** mulberry32 — small deterministic PRNG so sim output is stable across reloads. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimSpec {
  start: number;
  dailyVol: number; // proportional step size
  drift: number; // per-step proportional drift
  min?: number;
  weekly?: boolean;
}

const SPECS: Record<string, SimSpec> = {
  WALCL: { start: 6_700_000, dailyVol: 0.0015, drift: -0.0003, weekly: true }, // $M
  WTREGEN: { start: 780_000, dailyVol: 0.02, drift: 0.001, min: 50_000, weekly: true }, // $M, like FRED
  RRPONTSYD: { start: 180, dailyVol: 0.05, drift: -0.004, min: 0 }, // $B
  BAMLH0A0HYM2: { start: 3.4, dailyVol: 0.015, drift: 0.0005, min: 2.4 },
  BAMLC0A0CM: { start: 1.0, dailyVol: 0.01, drift: 0.0003, min: 0.7 },
  T10Y2Y: { start: 0.45, dailyVol: 0.04, drift: 0.001 },
  T10Y3M: { start: 0.2, dailyVol: 0.06, drift: 0.002 },
  DGS3MO: { start: 4.2, dailyVol: 0.004, drift: -0.0004, min: 0 },
  DGS2: { start: 3.9, dailyVol: 0.008, drift: -0.0002, min: 0 },
  DGS5: { start: 4.05, dailyVol: 0.008, drift: 0, min: 0 },
  DGS10: { start: 4.35, dailyVol: 0.008, drift: 0.0001, min: 0 },
  DGS30: { start: 4.6, dailyVol: 0.007, drift: 0.0001, min: 0 },
  T10YIE: { start: 2.3, dailyVol: 0.006, drift: 0.0002, min: 1 },
  DFII10: { start: 2.05, dailyVol: 0.012, drift: 0, min: -1 },
  VIXCLS: { start: 16.5, dailyVol: 0.06, drift: 0.001, min: 9 },
  NFCI: { start: -0.45, dailyVol: 0.03, drift: 0.001, weekly: true },
  DTWEXBGS: { start: 121, dailyVol: 0.004, drift: 0.0001 },
  DCOILWTICO: { start: 72, dailyVol: 0.018, drift: 0.0005, min: 20 },
  DHHNGSP: { start: 3.1, dailyVol: 0.035, drift: 0.001, min: 1 },
  SP500: { start: 6200, dailyVol: 0.009, drift: 0.0004 },
  COPPER: { start: 4.6, dailyVol: 0.012, drift: 0.0004, min: 2 }, // $/lb
  GOLD: { start: 3300, dailyVol: 0.009, drift: 0.0005, min: 1500 }, // $/oz
};

function isoDaysAgo(n: number, now: Date): string {
  const d = new Date(now.getTime() - n * 86400000);
  return d.toISOString().slice(0, 10);
}

/** NFCI is an additive index around 0 — proportional walks don't suit it. */
function simulateAdditive(spec: SimSpec, rand: () => number, dates: string[]): SeriesPoint[] {
  let v = spec.start;
  return dates.map((date) => {
    v += (rand() - 0.5) * 2 * spec.dailyVol + spec.drift;
    return { date, value: Math.round(v * 1000) / 1000 };
  });
}

export function simulateSeries(id: string, now: Date = new Date()): RawSeries {
  const spec = SPECS[id] ?? { start: 100, dailyVol: 0.01, drift: 0 };
  // Seed varies by series id so the walks differ, but is date-stable.
  let seed = 0;
  for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rand = mulberry32(seed + 7);

  const totalDays = 540; // ~ covers 252 trading days + weekends
  const dates: string[] = [];
  for (let n = totalDays; n >= 0; n--) {
    const date = new Date(now.getTime() - n * 86400000);
    const dow = date.getUTCDay();
    if (dow === 0 || dow === 6) continue; // skip weekends
    if (spec.weekly && dow !== 3) continue; // weekly series report Wednesdays
    dates.push(date.toISOString().slice(0, 10));
  }

  let points: SeriesPoint[];
  if (id === "NFCI" || id === "T10Y2Y" || id === "T10Y3M") {
    points = simulateAdditive(spec, rand, dates);
  } else {
    let v = spec.start;
    points = dates.map((date) => {
      const shock = (rand() - 0.5) * 2 * spec.dailyVol;
      v = v * (1 + shock + spec.drift);
      if (spec.min !== undefined && v < spec.min) v = spec.min;
      return { date, value: Math.round(v * 1000) / 1000 };
    });
  }

  return { id, points, source: "simulated" };
}

// ---------------- simulated news wire ----------------

const SIM_HEADLINES: { title: string; source: string }[] = [
  { title: "Fed officials signal no rush to cut as inflation progress stalls", source: "Sim Wire" },
  { title: "Core CPI comes in hotter than expected at 0.4% m/m", source: "Sim Wire" },
  { title: "Treasury 10-year auction tails 2.3bp on weak indirect demand", source: "Sim Wire" },
  { title: "Jobless claims rise unexpectedly to seven-month high", source: "Sim Wire" },
  { title: "OPEC+ extends production cuts through year-end", source: "Sim Wire" },
  { title: "China unveils new stimulus package targeting property sector", source: "Sim Wire" },
  { title: "Regional bank shares slide on commercial real estate writedowns", source: "Sim Wire" },
  { title: "ISM manufacturing PMI beats expectations, returns to expansion", source: "Sim Wire" },
  { title: "White House announces new tariffs on imported semiconductors", source: "Sim Wire" },
  { title: "Powell: policy well positioned, will respond to data as it evolves", source: "Sim Wire" },
  { title: "Crude inventories draw far more than expected as exports surge", source: "Sim Wire" },
  { title: "Retail sales miss forecasts as consumers pull back on discretionary", source: "Sim Wire" },
];

export function simulateNews(now: Date = new Date()): {
  title: string;
  source: string;
  publishedAt: string;
}[] {
  const rand = mulberry32(Math.floor(now.getTime() / 3600000)); // rotates hourly
  const shuffled = [...SIM_HEADLINES].sort(() => rand() - 0.5);
  return shuffled.slice(0, 9).map((h, i) => ({
    ...h,
    publishedAt: new Date(now.getTime() - (i * 38 + rand() * 25) * 60000).toISOString(),
  }));
}
