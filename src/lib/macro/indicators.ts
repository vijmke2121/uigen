// Pure computation: derived indicators, signal scoring, regime classification.
// Everything here is deterministic and unit-testable; no I/O.

import type {
  IndicatorReading,
  MacroSnapshot,
  RawSeries,
  RegimeName,
  RegimeState,
  SeriesPoint,
  Signal,
  SourceTag,
  YieldCurvePoint,
} from "./types";

// ---------------- math helpers ----------------

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

export function latest(points: SeriesPoint[]): number | undefined {
  return points.length ? points[points.length - 1].value : undefined;
}

/** Absolute change between the last point and `n` observations back. */
export function changeOver(points: SeriesPoint[], n: number): number | undefined {
  if (points.length <= n) return undefined;
  return points[points.length - 1].value - points[points.length - 1 - n].value;
}

/** Percent change between the last point and `n` observations back. */
export function pctChangeOver(points: SeriesPoint[], n: number): number | undefined {
  if (points.length <= n) return undefined;
  const prev = points[points.length - 1 - n].value;
  if (prev === 0) return undefined;
  return ((points[points.length - 1].value - prev) / Math.abs(prev)) * 100;
}

/** Z-score of the latest value vs. the trailing `lookback` observations. */
export function zScore(points: SeriesPoint[], lookback = 252): number | undefined {
  if (points.length < 30) return undefined;
  const window = points.slice(-lookback).map((p) => p.value);
  const mean = window.reduce((a, b) => a + b, 0) / window.length;
  const variance =
    window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length;
  const sd = Math.sqrt(variance);
  if (sd === 0) return 0;
  return (window[window.length - 1] - mean) / sd;
}

/** Trailing slice for sparklines. */
export function spark(points: SeriesPoint[], n = 130): SeriesPoint[] {
  return points.slice(-n);
}

/**
 * Forward-fill `weekly` onto the date grid of `daily`. For each daily date,
 * uses the most recent weekly observation at or before that date.
 */
export function forwardFillOnto(
  daily: SeriesPoint[],
  weekly: SeriesPoint[]
): SeriesPoint[] {
  const out: SeriesPoint[] = [];
  let wi = 0;
  for (const d of daily) {
    while (wi + 1 < weekly.length && weekly[wi + 1].date <= d.date) wi++;
    if (weekly.length && weekly[wi].date <= d.date) {
      out.push({ date: d.date, value: weekly[wi].value });
    }
  }
  return out;
}

// ---------------- derived series ----------------

/**
 * Net liquidity in $B: Fed balance sheet (WALCL, $M) minus Treasury General
 * Account (WTREGEN, $B) minus overnight reverse repo (RRPONTSYD, $B),
 * computed on the daily RRP date grid. This is the series that has tracked
 * S&P direction far better than the policy rate since 2020: QT that is fully
 * offset by TGA drawdown + RRP drain is not actually tightening for markets.
 */
export function computeNetLiquidity(
  walcl: SeriesPoint[],
  tga: SeriesPoint[],
  rrp: SeriesPoint[]
): SeriesPoint[] {
  if (!walcl.length || !tga.length || !rrp.length) return [];
  const walclB = walcl.map((p) => ({ date: p.date, value: p.value / 1000 }));
  const fedOnDaily = forwardFillOnto(rrp, walclB);
  const tgaOnDaily = forwardFillOnto(rrp, tga);
  const tgaMap = new Map(tgaOnDaily.map((p) => [p.date, p.value]));
  const rrpMap = new Map(rrp.map((p) => [p.date, p.value]));
  const out: SeriesPoint[] = [];
  for (const f of fedOnDaily) {
    const t = tgaMap.get(f.date);
    const r = rrpMap.get(f.date);
    if (t !== undefined && r !== undefined) {
      out.push({ date: f.date, value: f.value - t - r });
    }
  }
  return out;
}

/** Element-wise ratio of two series on their shared dates (a / b). */
export function ratioSeries(a: SeriesPoint[], b: SeriesPoint[]): SeriesPoint[] {
  const bMap = new Map(b.map((p) => [p.date, p.value]));
  const out: SeriesPoint[] = [];
  for (const p of a) {
    const bv = bMap.get(p.date);
    if (bv !== undefined && bv !== 0) out.push({ date: p.date, value: p.value / bv });
  }
  return out;
}

// ---------------- snapshot assembly ----------------

export interface SeriesBundle {
  // FRED ids (see sources.ts), each ascending by date
  [id: string]: RawSeries | undefined;
}

function get(bundle: SeriesBundle, id: string): SeriesPoint[] {
  return bundle[id]?.points ?? [];
}

function srcOf(bundle: SeriesBundle, id: string): SourceTag {
  return bundle[id]?.source ?? "simulated";
}

function reading(
  key: string,
  label: string,
  unit: string,
  points: SeriesPoint[],
  source: SourceTag,
  opts: { z?: boolean } = {}
): IndicatorReading | undefined {
  const value = latest(points);
  if (value === undefined) return undefined;
  return {
    key,
    label,
    value,
    unit,
    change5d: changeOver(points, 5),
    change20d: changeOver(points, 20),
    change60d: changeOver(points, 60),
    zScore1y: opts.z === false ? undefined : zScore(points),
    spark: spark(points),
    source,
  };
}

const SIGNAL_WEIGHTS: Record<string, number> = {
  liquidity: 0.16,
  credit: 0.16,
  growth: 0.12,
  curve: 0.1,
  realRates: 0.1,
  conditions: 0.1,
  dollar: 0.08,
  volatility: 0.08,
  inflation: 0.05,
  energyTax: 0.05,
};

export function buildSnapshot(bundle: SeriesBundle, asOf: string): MacroSnapshot {
  const walcl = get(bundle, "WALCL");
  // FRED reports WTREGEN in $M; normalize to $B to match RRPONTSYD.
  const tga = get(bundle, "WTREGEN").map((p) => ({ date: p.date, value: p.value / 1000 }));
  const rrp = get(bundle, "RRPONTSYD");
  const hy = get(bundle, "BAMLH0A0HYM2");
  const ig = get(bundle, "BAMLC0A0CM");
  const t10y2y = get(bundle, "T10Y2Y");
  const t10y3m = get(bundle, "T10Y3M");
  const dgs2 = get(bundle, "DGS2");
  const dgs10 = get(bundle, "DGS10");
  const breakeven = get(bundle, "T10YIE");
  const real10 = get(bundle, "DFII10");
  const vix = get(bundle, "VIXCLS");
  const nfci = get(bundle, "NFCI");
  const dollar = get(bundle, "DTWEXBGS");
  const wti = get(bundle, "DCOILWTICO");
  const natgas = get(bundle, "DHHNGSP");
  const spx = get(bundle, "SP500");
  const copper = get(bundle, "COPPER");
  const gold = get(bundle, "GOLD");

  const netLiq = computeNetLiquidity(walcl, tga, rrp);
  const copperGold = ratioSeries(copper, gold).map((p) => ({
    date: p.date,
    value: p.value * 1000, // copper $/lb vs gold $/oz — scale for readability
  }));

  const fredTag = srcOf(bundle, "WALCL");
  const cmdtyTag = srcOf(bundle, "COPPER");

  // ---- indicators (for display) ----
  const indicators = [
    reading("netLiquidity", "Net Liquidity (Fed BS − TGA − RRP)", "$B", netLiq, fredTag),
    reading("rrp", "Overnight Reverse Repo", "$B", rrp, srcOf(bundle, "RRPONTSYD")),
    reading("tga", "Treasury General Account", "$B", tga, srcOf(bundle, "WTREGEN")),
    reading("hyOas", "High Yield OAS", "%", hy, srcOf(bundle, "BAMLH0A0HYM2")),
    reading("igOas", "Investment Grade OAS", "%", ig, srcOf(bundle, "BAMLC0A0CM")),
    reading("t10y3m", "10Y − 3M Spread", "%", t10y3m, srcOf(bundle, "T10Y3M")),
    reading("t10y2y", "10Y − 2Y Spread", "%", t10y2y, srcOf(bundle, "T10Y2Y")),
    reading("breakeven10", "10Y Breakeven Inflation", "%", breakeven, srcOf(bundle, "T10YIE")),
    reading("real10", "10Y Real Yield (TIPS)", "%", real10, srcOf(bundle, "DFII10")),
    reading("vix", "VIX", "index", vix, srcOf(bundle, "VIXCLS")),
    reading("nfci", "Chicago Fed NFCI", "index", nfci, srcOf(bundle, "NFCI")),
    reading("dollar", "Broad Dollar Index", "index", dollar, srcOf(bundle, "DTWEXBGS")),
    reading("wti", "WTI Crude", "$/bbl", wti, srcOf(bundle, "DCOILWTICO")),
    reading("natgas", "Henry Hub Natural Gas", "$/MMBtu", natgas, srcOf(bundle, "DHHNGSP")),
    reading("spx", "S&P 500", "index", spx, srcOf(bundle, "SP500")),
    reading("copperGold", "Copper / Gold Ratio (×1000)", "ratio", copperGold, cmdtyTag),
  ].filter((r): r is IndicatorReading => r !== undefined);

  // ---- signals ----
  const signals: Signal[] = [];
  const push = (
    key: Signal["key"],
    label: string,
    score: number,
    headline: string,
    detail: string
  ) =>
    signals.push({
      key,
      label,
      score: clamp(score, -2, 2),
      weight: SIGNAL_WEIGHTS[key],
      headline,
      detail,
    });

  // 1. Liquidity: 4w + 13w net liquidity trend (~20 and ~65 trading days)
  const nl4w = changeOver(netLiq, 20);
  const nl13w = changeOver(netLiq, 65);
  if (nl4w !== undefined && nl13w !== undefined) {
    const s = (nl4w / 150 + nl13w / 400);
    push(
      "liquidity",
      "Net Liquidity",
      s,
      nl13w > 50
        ? `Liquidity injecting: ${fmtB(nl13w)} over 13w`
        : nl13w < -50
        ? `Liquidity draining: ${fmtB(nl13w)} over 13w`
        : "Net liquidity roughly flat",
      `Fed balance sheet net of TGA and RRP moved ${fmtB(nl4w)} over 4 weeks and ${fmtB(
        nl13w
      )} over 13 weeks. Rising net liquidity has been the single most reliable tailwind for index-level equities since 2020; a sustained drain (e.g. a TGA rebuild after a debt-ceiling resolution) is a headwind regardless of Fed rhetoric.`
    );
  }

  // 2. Credit: HY OAS — spread direction leads equities
  const hyLevel = latest(hy);
  const hyChg20bp = changeOver(hy, 20) !== undefined ? changeOver(hy, 20)! * 100 : undefined;
  const hyZ = zScore(hy);
  if (hyLevel !== undefined && hyChg20bp !== undefined) {
    let s = -hyChg20bp / 40;
    if (hyZ !== undefined && hyZ > 1) s -= 0.5;
    if (hyZ !== undefined && hyZ < -0.5) s += 0.3;
    push(
      "credit",
      "Credit (HY OAS)",
      s,
      hyChg20bp > 40
        ? `HY spreads widening fast: +${hyChg20bp.toFixed(0)}bp/20d — respect it`
        : hyChg20bp < -20
        ? `HY spreads tightening: ${hyChg20bp.toFixed(0)}bp/20d`
        : `HY OAS stable at ${hyLevel.toFixed(2)}%`,
      `High-yield OAS at ${hyLevel.toFixed(2)}%, ${hyChg20bp >= 0 ? "+" : ""}${hyChg20bp.toFixed(
        0
      )}bp over 20 sessions. Credit usually cracks before equities do. Spread widening of 40bp+ in a month while the index holds up is a divergence to respect, not fade.`
    );
  }

  // 3. Curve: inversion is the warning, the re-steepening is the trigger
  const s103 = latest(t10y3m);
  const s102 = latest(t10y2y);
  const steep60 = changeOver(t10y2y, 60);
  const twoYr60 = changeOver(dgs2, 60);
  if (s103 !== undefined && s102 !== undefined) {
    let s = 0;
    let headline = `Curve: 10y−3m ${fmtPct(s103)}, 10y−2y ${fmtPct(s102)}`;
    let detail = "";
    const bullSteepener =
      steep60 !== undefined &&
      twoYr60 !== undefined &&
      steep60 > 0.35 &&
      twoYr60 < -0.4 &&
      s103 < 0.5;
    if (bullSteepener) {
      s = -1.5;
      headline = "Bull steepener from inversion — historic recession-onset pattern";
      detail = `10y−2y steepened ${fmtPct(steep60!)} over 60 sessions driven by the 2y falling ${fmtPct(
        twoYr60!
      )}. The economy doesn't break while the curve is inverted — it breaks when the front end collapses as cuts get priced. This is the pattern that preceded 2001, 2008 and 2020.`;
    } else if (s103 < -0.25) {
      s = -0.5;
      detail = `10y−3m inverted at ${fmtPct(
        s103
      )}. Late-cycle: bank lending economics are impaired, but inversion alone has long and variable leads — the trigger is the re-steepening.`;
    } else if (steep60 !== undefined && steep60 > 0.3 && twoYr60 !== undefined && twoYr60 > -0.1) {
      s = -0.75;
      headline = "Bear steepener — term premium pressure";
      detail = `The curve is steepening with long yields rising (not front-end falling). That's supply/term-premium driven and pressures equity multiples and long duration simultaneously — the 'no hiding place' tape.`;
    } else if (s103 > 0.3 && s103 < 1.8) {
      s = 0.5;
      detail = `Normally-sloped curve (10y−3m ${fmtPct(s103)}): early/mid-cycle conditions, banks get paid to lend.`;
    } else {
      detail = `Curve in transition: 10y−3m ${fmtPct(s103)}, 10y−2y ${fmtPct(s102)}.`;
    }
    push("curve", "Yield Curve Dynamics", s, headline, detail);
  }

  // 4. Growth impulse: copper/gold + oil trend (global real demand proxies)
  const cg60 = pctChangeOver(copperGold, 60);
  const wti60 = pctChangeOver(wti, 60);
  const spx60 = pctChangeOver(spx, 60);
  if (cg60 !== undefined || wti60 !== undefined) {
    const parts: number[] = [];
    if (cg60 !== undefined) parts.push(cg60 / 5);
    if (wti60 !== undefined) parts.push(wti60 / 12);
    if (spx60 !== undefined) parts.push(spx60 / 10);
    const s = parts.reduce((a, b) => a + b, 0) / parts.length;
    push(
      "growth",
      "Global Growth Impulse",
      s,
      s > 0.4
        ? "Growth proxies firming (copper/gold, energy demand)"
        : s < -0.4
        ? "Growth proxies rolling over"
        : "Growth impulse mixed",
      `Copper/gold ${cg60 !== undefined ? fmtSigned(cg60) + "%/60d" : "n/a"}, WTI ${
        wti60 !== undefined ? fmtSigned(wti60) + "%/60d" : "n/a"
      }. Copper/gold is the market's purest real-growth vote and normally tracks the 10y yield — when they diverge, one of those markets is wrong and the resolution is tradeable.`
    );
  }

  // 5. Inflation impulse (positive score = inflation pressure RISING)
  const be60bp = changeOver(breakeven, 60) !== undefined ? changeOver(breakeven, 60)! * 100 : undefined;
  const wtiYoY = pctChangeOver(wti, 252);
  const ng60 = pctChangeOver(natgas, 60);
  if (be60bp !== undefined) {
    let s = be60bp / 20;
    if (wtiYoY !== undefined) s += wtiYoY / 60;
    if (ng60 !== undefined) s += ng60 / 40;
    s = clamp(s, -2, 2);
    push(
      "inflation",
      "Inflation Impulse",
      s,
      s > 0.5
        ? "Market-implied inflation re-accelerating"
        : s < -0.5
        ? "Disinflation in the price"
        : "Inflation expectations anchored",
      `10y breakevens ${fmtSigned(be60bp)}bp over 60 sessions; WTI ${
        wtiYoY !== undefined ? fmtSigned(wtiYoY) + "% YoY" : "n/a"
      }. Breakevens moving 20bp+ in a quarter changes the Fed's reaction function. Watch the energy pass-through: it shows up in breakevens weeks before CPI.`
    );
  }

  // 6. Real rates: the discount rate that actually matters for gold & duration
  const realLevel = latest(real10);
  const real60bp = changeOver(real10, 60) !== undefined ? changeOver(real10, 60)! * 100 : undefined;
  if (realLevel !== undefined && real60bp !== undefined) {
    let s = -real60bp / 35;
    if (realLevel > 2.2) s -= 0.3;
    if (realLevel < 1.0) s += 0.3;
    push(
      "realRates",
      "Real Yields",
      s,
      real60bp > 25
        ? `Real yields rising fast (+${real60bp.toFixed(0)}bp/60d) — multiple compression risk`
        : real60bp < -25
        ? `Real yields falling (${real60bp.toFixed(0)}bp/60d) — duration & gold tailwind`
        : `10y real at ${realLevel.toFixed(2)}% — stable`,
      `10y TIPS at ${realLevel.toFixed(2)}%, ${fmtSigned(
        real60bp
      )}bp over 60 sessions. Real yields — not nominals — set the bar for long-duration equities and gold. Gold rallying *with* rising reals signals central-bank/official-sector bid, which is information.`
    );
  }

  // 7. Dollar: the global financial-conditions thermostat
  const usd60 = pctChangeOver(dollar, 60);
  if (usd60 !== undefined) {
    const s = -usd60 / 3;
    push(
      "dollar",
      "US Dollar",
      s,
      usd60 > 3
        ? `Dollar wrecking-ball: +${usd60.toFixed(1)}%/60d`
        : usd60 < -3
        ? `Dollar weakening ${usd60.toFixed(1)}%/60d — global easing`
        : "Dollar range-bound",
      `Broad dollar ${fmtSigned(usd60)}% over 60 sessions. A fast-rising dollar tightens conditions for every offshore dollar borrower and mechanically hits S&P foreign earnings (~30% of revenue). The 'dollar smile': USD rallies both in US-exceptionalism booms and global crises — direction alone isn't the signal, pace is.`
    );
  }

  // 8. Volatility
  const vixLevel = latest(vix);
  const vix5 = pctChangeOver(vix, 5);
  if (vixLevel !== undefined) {
    let s = clamp((18 - vixLevel) / 6, -2, 1);
    if (vix5 !== undefined && vix5 > 25) s -= 0.5;
    push(
      "volatility",
      "Volatility Regime",
      s,
      vixLevel > 28
        ? `VIX elevated at ${vixLevel.toFixed(1)} — stressed tape`
        : vixLevel < 14
        ? `VIX ${vixLevel.toFixed(1)} — carry-friendly but complacent`
        : `VIX ${vixLevel.toFixed(1)} — normal regime`,
      `VIX at ${vixLevel.toFixed(1)}${
        vix5 !== undefined ? `, ${fmtSigned(vix5)}% over 5 sessions` : ""
      }. Sub-14 VIX feeds systematic re-leveraging (vol-target funds, CTAs) — flows that amplify the eventual unwind. A 25%+ 5-day VIX spike usually forces mechanical de-grossing regardless of fundamentals.`
    );
  }

  // 9. Financial conditions
  const nfciLevel = latest(nfci);
  const nfci13 = changeOver(nfci, 13); // weekly series
  if (nfciLevel !== undefined) {
    let s = -nfciLevel * 2;
    if (nfci13 !== undefined) s -= nfci13 * 4;
    push(
      "conditions",
      "Financial Conditions",
      s,
      nfciLevel < -0.3
        ? "Conditions loose — markets are easing for the Fed"
        : nfciLevel > 0
        ? "Conditions tight — restrictive impulse"
        : "Conditions near neutral",
      `Chicago Fed NFCI at ${nfciLevel.toFixed(2)} (negative = looser than average)${
        nfci13 !== undefined ? `, ${fmtSigned(nfci13)} over 13 weeks` : ""
      }. The Fed responds to conditions, not the reverse: very loose conditions invite hawkish pushback, very tight conditions force the pivot. Fade the extremes.`
    );
  }

  // 10. Energy tax on the consumer
  if (wtiYoY !== undefined) {
    let s = 0;
    let headline = "Energy not a macro tax currently";
    if (wtiYoY > 70) {
      s = -2;
      headline = `Oil +${wtiYoY.toFixed(0)}% YoY — demand-destruction zone`;
    } else if (wtiYoY > 40) {
      s = -1.5;
      headline = `Oil +${wtiYoY.toFixed(0)}% YoY — consumer tax building`;
    } else if (wtiYoY > 20) {
      s = -0.5;
      headline = `Oil +${wtiYoY.toFixed(0)}% YoY — watch the pass-through`;
    } else if (wtiYoY < -25) {
      s = 0.5;
      headline = `Oil ${wtiYoY.toFixed(0)}% YoY — disinflationary tailwind`;
    }
    push(
      "energyTax",
      "Energy Tax",
      s,
      headline,
      `WTI ${fmtSigned(wtiYoY)}% year-over-year. Oil up 40%+ YoY has preceded nearly every post-war US recession — it acts as a non-discretionary tax that hits exactly when the Fed can't ease against it.`
    );
  }

  // ---- composite ----
  // Inflation rising is a risk-asset headwind, so its contribution is negated.
  let composite = 0;
  let weightUsed = 0;
  for (const sig of signals) {
    const contribution = sig.key === "inflation" ? -sig.score : sig.score;
    composite += contribution * sig.weight;
    weightUsed += sig.weight;
  }
  composite = weightUsed > 0 ? (composite / weightUsed / 2) * 100 : 0;
  composite = clamp(Math.round(composite), -100, 100);

  // ---- regime ----
  const growthSig = signals.find((s) => s.key === "growth")?.score ?? 0;
  const creditSig = signals.find((s) => s.key === "credit")?.score ?? 0;
  const inflSig = signals.find((s) => s.key === "inflation")?.score ?? 0;
  const eqMomentum = spx60 !== undefined ? clamp(spx60 / 8, -2, 2) : 0;
  const growthImpulse = clamp(0.5 * growthSig + 0.25 * creditSig + 0.25 * eqMomentum, -2, 2);
  const inflationImpulse = clamp(inflSig, -2, 2);
  const regime = classifyRegime(growthImpulse, inflationImpulse);

  // ---- yield curve snapshot ----
  const curvePoints: YieldCurvePoint[] = [];
  const tenors: [string, number, string][] = [
    ["3M", 0.25, "DGS3MO"],
    ["2Y", 2, "DGS2"],
    ["5Y", 5, "DGS5"],
    ["10Y", 10, "DGS10"],
    ["30Y", 30, "DGS30"],
  ];
  for (const [tenor, years, id] of tenors) {
    const v = latest(get(bundle, id));
    if (v !== undefined) curvePoints.push({ tenor, years, yield: v });
  }

  return {
    asOf,
    sources: { fred: fredTag, commodities: cmdtyTag },
    indicators,
    signals,
    regime,
    composite,
    yieldCurve: curvePoints,
  };
}

export function classifyRegime(growth: number, inflation: number): RegimeState {
  let name: RegimeName;
  let description: string;
  const g = growth;
  const i = inflation;
  if (Math.abs(g) < 0.35 && Math.abs(i) < 0.35) {
    name = "Transitional";
    description =
      "Neither growth nor inflation impulse is decisive. Size down, stay liquid, and let the next data cluster pick the quadrant — transitions are where most macro money is lost.";
  } else if (g >= 0.35 && i < 0.35) {
    name = "Goldilocks";
    description =
      "Growth firm, inflation contained. The friendliest quadrant: duration and equities can rally together. Quality growth and long duration both work; the main risk is the regime working *too* well and re-igniting inflation.";
  } else if (g >= 0.35 && i >= 0.35) {
    name = "Reflation";
    description =
      "Growth and inflation rising together. Cyclicals, small caps, energy, financials and commodities lead; long duration is the funding short. Watch for the Fed turning hawkish into it.";
  } else if (g < 0.35 && i >= 0.35) {
    name = "Stagflation";
    description =
      "Growth fading while inflation pressure persists — the only quadrant where stocks AND bonds lose together. Real assets, energy, gold and cash carry the book. Wait for growth to crack properly before buying duration.";
  } else {
    name = "Deflationary Bust";
    description =
      "Growth and inflation falling together. Long duration is the trade; credit and cyclical equity are the shorts until policy responds. The buy signal is the policy panic, not the data bottom.";
  }
  const confidence = clamp((Math.abs(g) + Math.abs(i)) / 2.5, 0.2, 0.95);
  return { name, growthImpulse: round2(g), inflationImpulse: round2(i), confidence: round2(confidence), description };
}

// ---------------- formatting helpers ----------------

function fmtB(v: number): string {
  return `${v >= 0 ? "+" : "−"}$${Math.abs(v).toFixed(0)}B`;
}
function fmtPct(v: number): string {
  return `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;
}
function fmtSigned(v: number): string {
  return `${v >= 0 ? "+" : ""}${v.toFixed(v >= 100 || v <= -100 ? 0 : 1)}`;
}
function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
