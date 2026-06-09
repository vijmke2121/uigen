import { describe, expect, it } from "vitest";
import { buildPositionBook, buildTorqueList } from "../positions";
import { classifyRegime } from "../indicators";
import type { NewsPulse, Signal } from "../types";

const QUIET_PULSE: NewsPulse = { policy: 0, growth: 0, riskOff: 0, energy: 0, itemsConsidered: 0 };

function signals(overrides: Partial<Record<Signal["key"], number>> = {}): Signal[] {
  const keys: Signal["key"][] = [
    "liquidity", "credit", "curve", "growth", "inflation",
    "realRates", "dollar", "volatility", "conditions", "energyTax",
  ];
  return keys.map((key) => ({
    key,
    label: key,
    score: overrides[key] ?? 0,
    weight: 0.1,
    headline: "",
    detail: "",
  }));
}

describe("buildPositionBook", () => {
  it("stagflation playbook overweights gold, energy and cash; underweights equities", () => {
    const book = buildPositionBook(signals(), classifyRegime(-1, 1), -20, QUIET_PULSE);
    const gold = book.positions.find((p) => p.proxy.includes("GLD"))!;
    const spy = book.positions.find((p) => p.proxy.includes("SPY"))!;
    expect(gold.direction).toBe("Overweight");
    expect(spy.direction).toBe("Underweight");
    expect(book.stance).toContain("Stagflation");
  });

  it("deflationary bust makes duration the max-conviction long", () => {
    const book = buildPositionBook(signals(), classifyRegime(-1.5, -1.5), -40, QUIET_PULSE);
    const tlt = book.positions.find((p) => p.proxy.includes("TLT"))!;
    expect(tlt.direction).toBe("Overweight");
    expect(tlt.conviction).toBe(5);
  });

  it("credit override caps equity overweights to neutral", () => {
    const book = buildPositionBook(
      signals({ credit: -1.5 }),
      classifyRegime(1, 1), // reflation: cyclicals would be OW
      20,
      QUIET_PULSE
    );
    const equities = book.positions.filter((p) => /SPY|QQQ|IWM|XL/.test(p.proxy));
    expect(equities.some((p) => p.direction === "Overweight")).toBe(false);
    expect(book.notes.join(" ")).toMatch(/credit/i);
  });

  it("liquidity injection raises equity conviction", () => {
    const base = buildPositionBook(signals(), classifyRegime(1, -1), 20, QUIET_PULSE);
    const boosted = buildPositionBook(signals({ liquidity: 1.5 }), classifyRegime(1, -1), 20, QUIET_PULSE);
    const conv = (b: typeof base) =>
      b.positions.find((p) => p.proxy.includes("SPY"))!.conviction;
    expect(conv(boosted)).toBeGreaterThan(conv(base));
  });

  it("bull-steepener override upgrades duration", () => {
    const book = buildPositionBook(signals({ curve: -1.5 }), classifyRegime(1, 1), 0, QUIET_PULSE);
    const tlt = book.positions.find((p) => p.proxy.includes("TLT"))!;
    expect(tlt.direction).toBe("Overweight");
  });

  it("hot wire reduces the risk budget", () => {
    const calm = buildPositionBook(signals(), classifyRegime(1, -1), 30, QUIET_PULSE);
    const hot = buildPositionBook(signals(), classifyRegime(1, -1), 30, {
      ...QUIET_PULSE,
      riskOff: 2,
    });
    expect(hot.riskBudget).toBeLessThan(calm.riskBudget);
  });

  it("torque list always returns 5-10 ranked tickers with theses and exits", () => {
    const regimes = [
      classifyRegime(1.5, 1), classifyRegime(1.5, -1),
      classifyRegime(-1.5, 1.5), classifyRegime(-1.5, -1.5), classifyRegime(0, 0),
    ];
    for (const regime of regimes) {
      const list = buildTorqueList(signals(), regime, 0, QUIET_PULSE);
      expect(list.ideas.length).toBeGreaterThanOrEqual(5);
      expect(list.ideas.length).toBeLessThanOrEqual(10);
      list.ideas.forEach((idea, i) => {
        expect(idea.rank).toBe(i + 1);
        expect(idea.ticker).toMatch(/^[A-Z]{2,5}$/);
        expect(idea.why.length).toBeGreaterThan(20);
        expect(idea.invalidation.length).toBeGreaterThan(10);
      });
      // sorted descending by score
      const scores = list.ideas.map((x) => x.score);
      expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    }
  });

  it("torque list matches the regime: reflation favors commodity/cyclical torque, stagflation favors gold/energy", () => {
    const reflation = buildTorqueList(signals({ growth: 1.5 }), classifyRegime(1.5, 1), 20, QUIET_PULSE);
    const top5Reflation = reflation.ideas.slice(0, 5).map((x) => x.ticker);
    expect(top5Reflation.some((t) => ["COPX", "FCX", "XME", "XOP", "OIH"].includes(t))).toBe(true);

    const stag = buildTorqueList(signals({ inflation: 1.5, energyTax: -1.5 }), classifyRegime(-1.5, 1.5), -20, QUIET_PULSE);
    const top5Stag = stag.ideas.slice(0, 5).map((x) => x.ticker);
    expect(top5Stag.some((t) => ["GDX", "GDXJ", "XLE", "XOP", "SLV"].includes(t))).toBe(true);
    expect(top5Stag).not.toContain("XBI");
  });

  it("torque list trims under credit stress and bust regimes favor duration convexity", () => {
    const stressed = buildTorqueList(signals({ credit: -1.5 }), classifyRegime(1, 1), 0, QUIET_PULSE);
    expect(stressed.ideas.length).toBeLessThanOrEqual(6);
    expect(stressed.trimmedBy).toMatch(/credit/i);

    const bust = buildTorqueList(signals({ growth: -1.5, inflation: -1.5 }), classifyRegime(-1.5, -1.5), -40, QUIET_PULSE);
    expect(bust.ideas.slice(0, 4).map((x) => x.ticker)).toContain("ZROZ");
  });

  it("a hot energy wire pushes energy names up the torque list", () => {
    const quiet = buildTorqueList(signals(), classifyRegime(1.5, 1), 20, QUIET_PULSE);
    const hot = buildTorqueList(signals(), classifyRegime(1.5, 1), 20, { ...QUIET_PULSE, energy: 2 });
    const rankOf = (list: typeof quiet, t: string) =>
      list.ideas.find((x) => x.ticker === t)?.rank ?? 99;
    expect(rankOf(hot, "XOP")).toBeLessThan(rankOf(quiet, "XOP"));
  });

  it("keeps risk budget within [20, 90] and always carries the disclaimer", () => {
    const extremes = [
      buildPositionBook(signals({ volatility: -2 }), classifyRegime(-2, -2), -100, { ...QUIET_PULSE, riskOff: 5 }),
      buildPositionBook(signals({ liquidity: 2 }), classifyRegime(2, -2), 100, QUIET_PULSE),
    ];
    for (const book of extremes) {
      expect(book.riskBudget).toBeGreaterThanOrEqual(20);
      expect(book.riskBudget).toBeLessThanOrEqual(90);
      expect(book.disclaimer).toMatch(/not investment advice/i);
      for (const p of book.positions) {
        expect(p.conviction).toBeGreaterThanOrEqual(1);
        expect(p.conviction).toBeLessThanOrEqual(5);
        expect(p.invalidation.length).toBeGreaterThan(10);
      }
    }
  });
});
