import { describe, expect, it } from "vitest";
import {
  computeNewsPulse,
  interpretHeadline,
  pulseCompositeAdjustment,
} from "../news-interpreter";
import type { NewsItem, NewsPulse } from "../types";

function item(title: string, minutesAgo: number, now: number): NewsItem {
  return {
    id: title,
    title,
    source: "test",
    publishedAt: new Date(now - minutesAgo * 60000).toISOString(),
    simulated: false,
    interpretation: interpretHeadline(title),
  };
}

describe("interpretHeadline", () => {
  it("reads hawkish Fed talk: equities/duration down, USD up", () => {
    const r = interpretHeadline("Fed officials push back on cuts, signal higher for longer");
    expect(r.stance).toBe("hawkish");
    expect(r.topics).toContain("fed-policy");
    expect(r.impacts.equities).toBeLessThan(0);
    expect(r.impacts.duration).toBeLessThan(0);
    expect(r.impacts.usd).toBeGreaterThan(0);
    expect(r.importance).toBe(3);
  });

  it("reads a cool CPI print as dovish with strong duration bid", () => {
    const r = interpretHeadline("CPI cooler than expected as inflation eases broadly");
    expect(r.stance).toBe("dovish");
    expect(r.impacts.duration).toBeGreaterThan(1);
    expect(r.impacts.equities).toBeGreaterThan(0);
  });

  it("treats strong payrolls as a rates-channel event, not a pure equity positive", () => {
    const r = interpretHeadline("Payrolls surge past expectations, beating forecasts");
    expect(r.stance).toBe("growth-positive");
    expect(r.impacts.duration).toBeLessThan(0);
    expect(Math.abs(r.impacts.duration)).toBeGreaterThan(Math.abs(r.impacts.equities));
  });

  it("scores geopolitical escalation as risk-off with gold and oil bid", () => {
    const r = interpretHeadline("Missile attacks escalate near the Strait of Hormuz");
    expect(r.stance).toBe("risk-off");
    expect(r.impacts.gold).toBeGreaterThan(0);
    expect(r.impacts.oil).toBeGreaterThan(0);
    expect(r.impacts.equities).toBeLessThan(0);
  });

  it("flags credit events at maximum importance", () => {
    const r = interpretHeadline("Regional bank failure sparks contagion fears");
    expect(r.importance).toBe(3);
    expect(r.impacts.equities).toBe(-2);
  });

  it("amplifies on surprise/magnitude language", () => {
    const base = interpretHeadline("Retail sales miss forecasts");
    const loud = interpretHeadline("Retail sales unexpectedly plunge, missing forecasts");
    expect(loud.importance).toBeGreaterThanOrEqual(base.importance);
    expect(Math.abs(loud.impacts.equities)).toBeGreaterThanOrEqual(
      Math.abs(base.impacts.equities)
    );
  });

  it("returns neutral noise for non-macro headlines", () => {
    const r = interpretHeadline("Celebrity launches new sneaker line");
    expect(r.importance).toBe(0);
    expect(r.impacts.equities).toBe(0);
  });

  it("notes the TGA-rebuild catch on debt-ceiling resolution", () => {
    const r = interpretHeadline("Congress passes debt ceiling deal, averting default");
    expect(r.summary).toMatch(/TGA|liquidity/i);
  });
});

describe("computeNewsPulse", () => {
  const now = Date.parse("2026-06-10T15:00:00Z");

  it("weights recent items more than old ones", () => {
    const recent = computeNewsPulse(
      [item("Fed signals dovish pivot with rate cuts ahead", 10, now)],
      now
    );
    const stale = computeNewsPulse(
      [item("Fed signals dovish pivot with rate cuts ahead", 600, now)],
      now
    );
    expect(recent.policy).toBeGreaterThan(stale.policy);
    expect(stale.policy).toBeGreaterThan(0);
  });

  it("ignores items older than the decay horizon and neutral noise", () => {
    const pulse = computeNewsPulse(
      [
        item("Fed signals dovish pivot with rate cuts ahead", 100000, now),
        item("Celebrity launches new sneaker line", 5, now),
      ],
      now
    );
    expect(pulse.itemsConsidered).toBe(0);
    expect(pulse.policy).toBe(0);
  });

  it("accumulates risk-off intensity", () => {
    const pulse = computeNewsPulse(
      [
        item("Bank failure sparks contagion fears", 15, now),
        item("Missile attack escalates conflict", 30, now),
      ],
      now
    );
    expect(pulse.riskOff).toBeGreaterThan(0.5);
  });
});

describe("pulseCompositeAdjustment", () => {
  it("is bounded to ±15", () => {
    const hot: NewsPulse = { policy: 10, growth: 10, riskOff: 0, energy: 0, itemsConsidered: 5 };
    const cold: NewsPulse = { policy: -10, growth: -10, riskOff: 10, energy: 0, itemsConsidered: 5 };
    expect(pulseCompositeAdjustment(hot)).toBe(15);
    expect(pulseCompositeAdjustment(cold)).toBe(-15);
  });
});
