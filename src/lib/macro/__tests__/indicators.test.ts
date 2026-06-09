import { describe, expect, it } from "vitest";
import {
  buildSnapshot,
  changeOver,
  clamp,
  classifyRegime,
  computeNetLiquidity,
  forwardFillOnto,
  pctChangeOver,
  ratioSeries,
  zScore,
  type SeriesBundle,
} from "../indicators";
import { simulateSeries } from "../sim";
import { FRED_IDS } from "../sources";
import type { SeriesPoint } from "../types";

function pts(values: number[], startDay = 1): SeriesPoint[] {
  return values.map((value, i) => ({
    date: `2026-01-${String(startDay + i).padStart(2, "0")}`,
    value,
  }));
}

describe("math helpers", () => {
  it("clamps to bounds", () => {
    expect(clamp(5, -2, 2)).toBe(2);
    expect(clamp(-5, -2, 2)).toBe(-2);
    expect(clamp(1, -2, 2)).toBe(1);
  });

  it("computes change over n observations", () => {
    expect(changeOver(pts([1, 2, 3, 4]), 2)).toBe(2);
    expect(changeOver(pts([1, 2]), 5)).toBeUndefined();
  });

  it("computes percent change", () => {
    expect(pctChangeOver(pts([100, 110]), 1)).toBeCloseTo(10);
  });

  it("z-score of a constant series is 0", () => {
    expect(zScore(pts(Array(40).fill(7)))).toBe(0);
  });

  it("z-score is positive for a value above the window mean", () => {
    const series = pts([...Array(39).fill(10), 20]);
    expect(zScore(series)!).toBeGreaterThan(2);
  });
});

describe("forwardFillOnto", () => {
  it("carries the latest weekly value onto daily dates", () => {
    const daily = pts([0, 0, 0, 0, 0, 0], 1); // jan 1..6
    const weekly: SeriesPoint[] = [
      { date: "2026-01-01", value: 100 },
      { date: "2026-01-04", value: 200 },
    ];
    const out = forwardFillOnto(daily, weekly);
    expect(out.find((p) => p.date === "2026-01-03")!.value).toBe(100);
    expect(out.find((p) => p.date === "2026-01-05")!.value).toBe(200);
  });
});

describe("computeNetLiquidity", () => {
  it("computes WALCL/1000 - TGA - RRP on the daily grid", () => {
    const walcl = [{ date: "2026-01-01", value: 7_000_000 }]; // $7T in $M
    const tga = [{ date: "2026-01-01", value: 700 }];
    const rrp = pts([300, 250], 2); // jan 2, jan 3
    const out = computeNetLiquidity(walcl, tga, rrp);
    expect(out).toHaveLength(2);
    expect(out[0].value).toBe(7000 - 700 - 300);
    expect(out[1].value).toBe(7000 - 700 - 250);
  });

  it("returns empty when any input is missing", () => {
    expect(computeNetLiquidity([], pts([1]), pts([1]))).toEqual([]);
  });
});

describe("ratioSeries", () => {
  it("divides on shared dates only", () => {
    const a = pts([10, 20], 1);
    const b = [{ date: "2026-01-02", value: 4 }];
    const out = ratioSeries(a, b);
    expect(out).toEqual([{ date: "2026-01-02", value: 5 }]);
  });
});

describe("classifyRegime", () => {
  it("maps the four quadrants", () => {
    expect(classifyRegime(1, -1).name).toBe("Goldilocks");
    expect(classifyRegime(1, 1).name).toBe("Reflation");
    expect(classifyRegime(-1, 1).name).toBe("Stagflation");
    expect(classifyRegime(-1, -1).name).toBe("Deflationary Bust");
    expect(classifyRegime(0.1, -0.1).name).toBe("Transitional");
  });

  it("confidence rises with impulse magnitude", () => {
    expect(classifyRegime(2, 2).confidence).toBeGreaterThan(
      classifyRegime(0.4, 0.4).confidence
    );
  });
});

describe("buildSnapshot on simulated bundle", () => {
  const bundle: SeriesBundle = {};
  const now = new Date("2026-06-10T12:00:00Z");
  for (const id of [...FRED_IDS, "COPPER", "GOLD"]) {
    bundle[id] = simulateSeries(id, now);
  }
  const snap = buildSnapshot(bundle, now.toISOString());

  it("produces all ten signals", () => {
    expect(snap.signals.map((s) => s.key).sort()).toEqual(
      [
        "conditions",
        "credit",
        "curve",
        "dollar",
        "energyTax",
        "growth",
        "inflation",
        "liquidity",
        "realRates",
        "volatility",
      ].sort()
    );
  });

  it("keeps every score in [-2, 2] and composite in [-100, 100]", () => {
    for (const s of snap.signals) {
      expect(s.score).toBeGreaterThanOrEqual(-2);
      expect(s.score).toBeLessThanOrEqual(2);
    }
    expect(snap.composite).toBeGreaterThanOrEqual(-100);
    expect(snap.composite).toBeLessThanOrEqual(100);
  });

  it("includes a full yield curve and net liquidity indicator", () => {
    expect(snap.yieldCurve.map((c) => c.tenor)).toEqual(["3M", "2Y", "5Y", "10Y", "30Y"]);
    expect(snap.indicators.find((i) => i.key === "netLiquidity")).toBeDefined();
  });

  it("classifies a regime with bounded confidence", () => {
    expect(snap.regime.confidence).toBeGreaterThanOrEqual(0.2);
    expect(snap.regime.confidence).toBeLessThanOrEqual(0.95);
  });
});
