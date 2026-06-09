// Position engine: maps regime + signals + news pulse into a model book.
// Pure and unit-testable. Output is decision support, not advice — every idea
// carries an explicit invalidation so the user knows what would flip it.

import { clamp } from "./indicators";
import type {
  Direction,
  NewsPulse,
  PositionBook,
  PositionIdea,
  RegimeName,
  RegimeState,
  Signal,
  TorqueIdea,
  TorqueList,
} from "./types";

const DISCLAIMER =
  "Rules-based model output computed from public data. Not investment advice. " +
  "Signals can be wrong, stale, or regime-inappropriate; sizing, execution and risk are yours.";

interface Draft {
  asset: string;
  proxy: string;
  direction: Direction;
  conviction: number; // mutable during overrides, clamped 1..5 at the end
  thesis: string[];
  invalidation: string;
}

function sig(signals: Signal[], key: Signal["key"]): number {
  return signals.find((s) => s.key === key)?.score ?? 0;
}

export function buildPositionBook(
  signals: Signal[],
  regime: RegimeState,
  composite: number,
  pulse: NewsPulse
): PositionBook {
  const liquidity = sig(signals, "liquidity");
  const credit = sig(signals, "credit");
  const curve = sig(signals, "curve");
  const realRates = sig(signals, "realRates");
  const dollar = sig(signals, "dollar");
  const vol = sig(signals, "volatility");
  const inflation = sig(signals, "inflation");

  const notes: string[] = [];
  let drafts: Draft[] = [];

  // ---- regime playbook ----
  switch (regime.name) {
    case "Goldilocks":
      drafts = [
        d("US Large-Cap Equities", "SPY", "Overweight", 4, [
          "Goldilocks: growth firm with inflation contained — multiples and earnings can expand together.",
        ], "Inflation impulse turning positive (breakevens +20bp/quarter) or HY OAS widening 40bp+ from the lows."),
        d("Quality Growth / Megacap", "QQQ", "Overweight", 4, [
          "Falling-to-stable real yields with solid growth is the best tape for long-duration equities.",
        ], "10y real yield rising 35bp+ in 60 sessions."),
        d("Long Duration Treasuries", "TLT", "Overweight", 3, [
          "Contained inflation lets duration work as both carry and the recession hedge.",
        ], "Re-acceleration in breakevens or a string of weak Treasury auctions (term-premium repricing)."),
        d("Small Caps", "IWM", "Neutral", 3, [
          "Benefit from easy conditions but need credit confirmation — they are the most spread-sensitive equity bucket.",
        ], "HY OAS widening trend for 4+ weeks."),
        d("Gold", "GLD", "Neutral", 2, [
          "No crisis bid and no inflation bid in goldilocks; hold only the structural (central-bank-buying) allocation.",
        ], "Real yields breaking lower or USD breaking down accelerates gold."),
        d("Cash / T-Bills", "SGOV", "Underweight", 3, [
          "Opportunity cost is highest in this quadrant; deploy toward risk.",
        ], "Composite score rolling below 0."),
      ];
      break;

    case "Reflation":
      drafts = [
        d("Cyclical Sectors (Industrials/Financials/Energy)", "XLI / XLF / XLE", "Overweight", 4, [
          "Reflation: nominal growth accrues to cyclical earnings; financials get the steeper curve.",
        ], "Copper/gold ratio rolling over for 3+ weeks — the growth leg failing."),
        d("Small Caps", "IWM", "Overweight", 3, [
          "Highest beta to domestic nominal growth; works while credit stays tight (spreads low).",
        ], "HY OAS widening 40bp+ or NFCI tightening trend."),
        d("Energy / Commodities", "XLE / DBC", "Overweight", 4, [
          "Demand-driven commodity bid plus inflation hedge in one position.",
        ], "Oil demand indicators rolling while supply returns — watch crude curve flipping to contango."),
        d("TIPS over Nominals", "SCHP", "Overweight", 3, [
          "Breakevens re-rating does the work; you keep the duration hedge without the inflation short.",
        ], "Breakevens stalling below prior highs."),
        d("Long Duration Treasuries", "TLT", "Underweight", 4, [
          "The funding short of the regime: rising nominal growth + term premium is duration's worst tape.",
        ], "Growth impulse cracking (copper/gold down, claims up) flips this to overweight quickly."),
        d("US Dollar", "UUP", "Underweight", 2, [
          "Global reflation usually means the dollar bleeds as capital seeks higher-beta growth.",
        ], "A hawkish-Fed repricing (2y yields up fast) re-bids USD."),
      ];
      break;

    case "Stagflation":
      drafts = [
        d("Energy / Real Assets", "XLE / DBC", "Overweight", 4, [
          "The only equity sector whose earnings are the *cause* of the problem; pricing power is structural here.",
        ], "Demand destruction: oil down 15%+ with growth data still weakening."),
        d("Gold", "GLD", "Overweight", 4, [
          "Stagflation is gold's home regime: real yields capped by weak growth while inflation erodes everything else.",
        ], "A genuinely hawkish Fed driving real yields decisively higher."),
        d("Cash / T-Bills", "SGOV", "Overweight", 4, [
          "Positive nominal carry while both stocks and bonds struggle — dry powder for the eventual bust or pivot.",
        ], "Growth cracking properly (claims trend up) — then rotate cash into duration."),
        d("US Large-Cap Equities", "SPY", "Underweight", 4, [
          "Margin compression from input costs plus multiple compression from rates — the double hit.",
        ], "Inflation impulse breaking down while growth stabilizes (regime exits to goldilocks)."),
        d("Long Duration Treasuries", "TLT", "Underweight", 3, [
          "Premature duration buying is the classic stagflation error — wait for growth to actually crack.",
        ], "Payrolls/claims deteriorating decisively flips duration to strong overweight."),
        d("Pricing-Power Equities (Staples/Healthcare tilt)", "XLP / XLV", "Neutral", 3, [
          "Relative shelter: inelastic demand and pass-through pricing.",
        ], "Regime exit toward reflation favors cyclicals over defensives."),
      ];
      break;

    case "Deflationary Bust":
      drafts = [
        d("Long Duration Treasuries", "TLT", "Overweight", 5, [
          "The trade of the regime: growth and inflation falling together is maximum duration tailwind.",
        ], "Policy panic delivered (emergency cuts/QE) — that's the signal to rotate back to risk."),
        d("Cash / USD", "SGOV / UUP", "Overweight", 4, [
          "Dollar shortage dynamics: in a global deleveraging, USD is the squeezed liability.",
        ], "Coordinated central-bank liquidity response (swap lines, QE restart)."),
        d("Gold", "GLD", "Overweight", 3, [
          "Lags at first (margin-call selling), then leads once real yields collapse — scale in on the policy response.",
        ], "Real yields rising despite weak growth (policy mistake scenario) caps gold."),
        d("US Large-Cap Equities", "SPY", "Underweight", 4, [
          "Earnings revisions have further to fall than multiples have to expand until policy responds.",
        ], "The policy panic + credit spreads peaking — buy the response, not the data bottom."),
        d("High Yield Credit", "HYG", "Underweight", 4, [
          "Defaults are a lagging realization; spreads rarely peak before the policy response.",
        ], "HY OAS peaking and rolling over with Fed easing delivered."),
      ];
      break;

    default: // Transitional
      drafts = [
        d("US Large-Cap Equities", "SPY", "Neutral", 2, [
          "No quadrant conviction — run benchmark weight and wait for the data to cluster.",
        ], "Two consecutive growth/inflation surprises in the same direction define the new regime."),
        d("Long Duration Treasuries", "TLT", "Neutral", 2, [
          "Barbell against equity risk without a directional duration bet.",
        ], "Curve dynamics resolving (sustained bull or bear steepener) picks the direction."),
        d("Gold", "GLD", "Neutral", 3, [
          "The asset that works in three of four exit-quadrants from here; structural central-bank bid persists.",
        ], "A goldilocks resolution (strong growth, falling inflation) is gold's worst exit."),
        d("Cash / T-Bills", "SGOV", "Overweight", 3, [
          "Transitions are where forced errors happen; positive carry while optionality stays cheap.",
        ], "Regime confidence rising above ~0.5 — redeploy toward the winning quadrant."),
      ];
      break;
  }

  // ---- overrides: the tells that outrank the quadrant ----

  if (credit <= -1.25) {
    for (const p of drafts) {
      if (isEquity(p) && p.direction === "Overweight") {
        p.direction = "Neutral";
        p.conviction = Math.max(1, p.conviction - 1);
        p.thesis.push("⚠ Override: HY spreads are widening fast — credit is the tell, and it caps all equity overweights.");
      }
    }
    notes.push("Credit override active: HY OAS widening hard. Equity overweights capped to neutral until spreads stabilize — credit has led every major equity drawdown.");
  }

  if (liquidity >= 1) {
    for (const p of drafts) {
      if (isEquity(p) && p.direction !== "Underweight") {
        p.conviction = Math.min(5, p.conviction + 1);
        p.thesis.push("Net liquidity is injecting — the most reliable index tailwind of the QT era.");
      }
    }
    notes.push("Liquidity tailwind: Fed BS net of TGA/RRP is expanding. Drawdowns tend to stay shallow while this persists.");
  } else if (liquidity <= -1) {
    for (const p of drafts) {
      if (isEquity(p) && p.direction === "Overweight") {
        p.conviction = Math.max(1, p.conviction - 1);
        p.thesis.push("⚠ Net liquidity draining — index upside is fighting the plumbing.");
      }
    }
    notes.push("Liquidity drain active (TGA rebuild / RRP dynamics / QT). Rallies are sellable until the drain abates.");
  }

  if (curve <= -1.25) {
    for (const p of drafts) {
      // This override outranks the quadrant playbook: the bull-steepener
      // pattern flips duration long even where the regime had it short.
      if (p.proxy.includes("TLT")) {
        p.direction = "Overweight";
        p.conviction = Math.min(5, p.conviction + 1);
        p.thesis.push("Bull-steepener pattern: front-end collapse is the historical recession trigger — duration is the hedge that pays.");
      }
      if (p.proxy.includes("IWM") && p.direction === "Overweight") {
        p.direction = "Neutral";
        p.thesis.push("⚠ Bull steepener: small caps are the most recession-sensitive equity bucket.");
      }
    }
    notes.push("Curve override: bull steepening from inversion — the pattern that preceded 2001/2008/2020. Duration upgraded, small caps capped.");
  }

  if (dollar <= -1) {
    notes.push("Dollar wrecking-ball active (+3%+ in 60 sessions): pressure on multinationals' earnings and EM dollar borrowers. Domestic-revenue tilt within equities; a tactical USD long is the natural hedge.");
  }

  if (realRates <= -1 ) {
    for (const p of drafts) {
      if (p.proxy.includes("QQQ") && p.direction === "Overweight") {
        p.conviction = Math.max(1, p.conviction - 1);
        p.thesis.push("⚠ Real yields rising fast — the longest-duration equities are most exposed.");
      }
      if (p.proxy.includes("GLD") && p.direction === "Overweight") {
        p.conviction = Math.max(1, p.conviction - 1);
        p.thesis.push("⚠ Rising real yields raise gold's hurdle unless the official-sector bid absorbs it.");
      }
    }
  }

  // ---- news-pulse tactical layer ----
  if (pulse.riskOff > 0.8) {
    notes.push(`Wire is hot (risk-off pulse ${pulse.riskOff.toFixed(1)}): tighten stops, prefer limit orders, and let the first hour of repricing pass before adding risk.`);
  }
  if (pulse.policy > 0.6) {
    notes.push("News pulse skews dovish over the last few hours — front-end duration is the cleanest expression if the data confirms.");
  } else if (pulse.policy < -0.6) {
    notes.push("News pulse skews hawkish — expect pressure on duration and multiple-sensitive equities into the next data print.");
  }
  if (pulse.energy > 0.8) {
    notes.push("Energy supply-shock pulse on the wire: oil-up-on-supply is stagflationary (unlike oil-up-on-demand). Energy equities hedge the rest of the book.");
  }

  // ---- risk budget ----
  let riskBudget = 50 + composite / 4;
  if (vol < -1) riskBudget -= 15;
  riskBudget -= Math.min(15, pulse.riskOff * 8);
  riskBudget = Math.round(clamp(riskBudget, 20, 90));

  const stance =
    composite >= 30 ? "Risk-on" :
    composite >= 10 ? "Constructive" :
    composite > -10 ? "Neutral / two-way" :
    composite > -30 ? "Defensive" : "Risk-off";

  const positions: PositionIdea[] = drafts.map((p) => ({
    asset: p.asset,
    proxy: p.proxy,
    direction: p.direction,
    conviction: clamp(Math.round(p.conviction), 1, 5) as PositionIdea["conviction"],
    thesis: p.thesis,
    invalidation: p.invalidation,
  }));

  // Inflation context note
  if (inflation > 0.75) {
    notes.push("Inflation impulse is positive: favor TIPS over nominal duration for any bond exposure, and pricing-power names within equities.");
  }

  return { stance: `${stance} — ${regime.name}`, riskBudget, positions, notes, disclaimer: DISCLAIMER };
}

function d(
  asset: string,
  proxy: string,
  direction: Direction,
  conviction: number,
  thesis: string[],
  invalidation: string
): Draft {
  return { asset, proxy, direction, conviction, thesis, invalidation };
}

function isEquity(p: Draft): boolean {
  return /SPY|QQQ|IWM|XL|HYG/.test(p.proxy);
}

// ====================== TORQUE LIST ======================
// Ranked "buy today" tickers: the highest-beta liquid expressions of whatever
// the regime + signal stack currently favors. Long-only by design — shorts
// and hedges live in the model book; this list answers "where's the torque?".

type Theme =
  | "energy" | "copper" | "commodities" | "smallcap" | "banks"
  | "growth" | "semis" | "goldminers" | "gold" | "duration"
  | "em" | "defense" | "uranium" | "silver";

interface TorqueCandidate {
  ticker: string;
  name: string;
  vehicle: "ETF" | "Stock";
  torque: 1 | 2 | 3 | 4 | 5;
  leveredAlt?: string;
  affinity: Partial<Record<RegimeName, number>>; // 0..3 fit per regime
  themes: Theme[];
  baseWhy: string;
  invalidation: string;
}

const TORQUE_LIBRARY: TorqueCandidate[] = [
  { ticker: "COPX", name: "Copper Miners", vehicle: "ETF", torque: 5, affinity: { Reflation: 3, Goldilocks: 1 }, themes: ["copper", "commodities"], baseWhy: "Purest equity torque on the global growth impulse; miners lever the copper price 2-3x.", invalidation: "Copper/gold ratio rolling over for 3+ weeks." },
  { ticker: "FCX", name: "Freeport-McMoRan", vehicle: "Stock", torque: 5, affinity: { Reflation: 3 }, themes: ["copper"], baseWhy: "The liquid single-name copper lever; moves like the metal with operating leverage on top.", invalidation: "Copper breaking its 100-day with China credit data soft." },
  { ticker: "XME", name: "S&P Metals & Mining", vehicle: "ETF", torque: 4, affinity: { Reflation: 3, Stagflation: 1.5 }, themes: ["commodities", "copper"], baseWhy: "Broad metals torque — steel, copper, aluminum, coal — the reflation basket in one line.", invalidation: "Growth impulse flipping negative (copper/gold + PMIs)." },
  { ticker: "XOP", name: "Oil & Gas E&P", vehicle: "ETF", torque: 4, affinity: { Reflation: 2.5, Stagflation: 3 }, themes: ["energy"], baseWhy: "E&Ps are the high-beta crude expression — equal-weight, so the torque isn't diluted by megacap integrateds.", invalidation: "Crude curve flipping to contango (supply overwhelming demand)." },
  { ticker: "OIH", name: "Oil Services", vehicle: "ETF", torque: 5, affinity: { Reflation: 2, Stagflation: 2.5 }, themes: ["energy"], baseWhy: "Services are the second derivative of capex — the last leg of an energy cycle and the most violent.", invalidation: "Rig counts and E&P capex guidance rolling over." },
  { ticker: "XLE", name: "Energy Select", vehicle: "ETF", torque: 3, affinity: { Reflation: 2.5, Stagflation: 3 }, themes: ["energy"], baseWhy: "The carry-paying energy expression: dividends + buybacks while the supply story plays out.", invalidation: "Oil down 15%+ with growth data still weakening (demand destruction)." },
  { ticker: "IWM", name: "Russell 2000", vehicle: "ETF", torque: 3, leveredAlt: "TNA (3x)", affinity: { Reflation: 3, Goldilocks: 2 }, themes: ["smallcap"], baseWhy: "Highest index-level beta to domestic nominal growth and easing credit.", invalidation: "HY OAS widening 40bp+ from here — small caps die first on credit." },
  { ticker: "KRE", name: "Regional Banks", vehicle: "ETF", torque: 4, affinity: { Reflation: 2.5 }, themes: ["banks", "smallcap"], baseWhy: "Steepening curve + tight spreads = the regional bank earnings trade, still under-owned.", invalidation: "Curve re-flattening or any CRE credit headline cluster." },
  { ticker: "SMH", name: "Semiconductors", vehicle: "ETF", torque: 4, leveredAlt: "SOXL (3x)", affinity: { Goldilocks: 3, Reflation: 1.5 }, themes: ["semis", "growth"], baseWhy: "The cycle's highest-quality torque: AI capex + cyclical recovery in one ticker.", invalidation: "10y real yield rising 35bp+/60d or a megacap capex guidance cut." },
  { ticker: "QQQ", name: "Nasdaq 100", vehicle: "ETF", torque: 3, leveredAlt: "TQQQ (3x)", affinity: { Goldilocks: 3, Transitional: 1 }, themes: ["growth"], baseWhy: "Quality-growth beta with falling-real-yield tailwind; the default goldilocks expression.", invalidation: "Real yields breaking higher with breakevens flat (hawkish repricing)." },
  { ticker: "XBI", name: "Biotech (equal-weight)", vehicle: "ETF", torque: 5, affinity: { Goldilocks: 2.5 }, themes: ["growth"], baseWhy: "The most rate-sensitive equity bucket — pure duration torque in equity form when reals fall.", invalidation: "Real yields turning back up; XBI is a falling-rates trade, period." },
  { ticker: "GDX", name: "Gold Miners", vehicle: "ETF", torque: 4, affinity: { Stagflation: 3, "Deflationary Bust": 2, Transitional: 1.5 }, themes: ["goldminers", "gold"], baseWhy: "Miners lever gold 2x with margin expansion as energy input costs lag the metal.", invalidation: "Real yields decisively higher on a genuinely hawkish Fed." },
  { ticker: "GDXJ", name: "Junior Gold Miners", vehicle: "ETF", torque: 5, affinity: { Stagflation: 2.5, "Deflationary Bust": 1.5 }, themes: ["goldminers", "gold"], baseWhy: "The junior basket is the max-octane gold expression — illiquidity premium cuts both ways.", invalidation: "Gold losing its 50-day with the official-sector bid fading." },
  { ticker: "GLD", name: "Gold", vehicle: "ETF", torque: 2, affinity: { Stagflation: 2.5, "Deflationary Bust": 2, Transitional: 2 }, themes: ["gold"], baseWhy: "The asset that works in three of four regime exits; structural central-bank bid underneath.", invalidation: "A goldilocks resolution — strong growth with falling inflation." },
  { ticker: "SLV", name: "Silver", vehicle: "ETF", torque: 4, affinity: { Stagflation: 2.5, Reflation: 1.5 }, themes: ["silver", "gold", "commodities"], baseWhy: "Gold's high-beta cousin with an industrial (solar) demand kicker — torque on both monetary and growth bids.", invalidation: "Gold/silver ratio breaking higher (silver underperforming = risk appetite fading)." },
  { ticker: "ZROZ", name: "25+ Yr STRIPS", vehicle: "ETF", torque: 4, leveredAlt: "TMF (3x TLT)", affinity: { "Deflationary Bust": 3, Transitional: 1 }, themes: ["duration"], baseWhy: "Maximum duration convexity — the bust-regime trade with the most torque per dollar.", invalidation: "Hot inflation print or a tailing 30y auction (term premium repricing)." },
  { ticker: "TLT", name: "20+ Yr Treasuries", vehicle: "ETF", torque: 2, affinity: { "Deflationary Bust": 3, Goldilocks: 1.5, Transitional: 1.5 }, themes: ["duration"], baseWhy: "The liquid duration workhorse; carry plus the recession hedge.", invalidation: "Breakevens re-accelerating 20bp+/quarter." },
  { ticker: "EEM", name: "Emerging Markets", vehicle: "ETF", torque: 3, affinity: { Reflation: 2 }, themes: ["em"], baseWhy: "Weak-dollar reflation is EM's regime: commodity exporters + the carry bid in one ticker.", invalidation: "Broad dollar +3%/60d — the wrecking ball overrides everything else." },
  { ticker: "FXI", name: "China Large-Cap", vehicle: "ETF", torque: 4, affinity: { Reflation: 1.5 }, themes: ["em"], baseWhy: "Maximum torque on a China stimulus impulse; the most-hated longs move the hardest.", invalidation: "Stimulus headlines without credit data follow-through within a month." },
  { ticker: "ITA", name: "Aerospace & Defense", vehicle: "ETF", torque: 3, affinity: { Stagflation: 1.5, Transitional: 1.5, Reflation: 1, Goldilocks: 1 }, themes: ["defense"], baseWhy: "The geopolitical-escalation hedge that pays its way in every regime via the rearmament cycle.", invalidation: "Broad de-escalation (ceasefires holding, defense budget fights)." },
  { ticker: "URNM", name: "Uranium Miners", vehicle: "ETF", torque: 5, affinity: { Reflation: 1.5, Goldilocks: 1.5, Stagflation: 1.5 }, themes: ["uranium", "energy"], baseWhy: "Structural supply deficit + AI-datacenter power demand; smallest float in the energy complex = max torque.", invalidation: "Utility contracting cycle pausing or a major restart/supply surprise." },
  { ticker: "PDBC", name: "Diversified Commodities", vehicle: "ETF", torque: 3, affinity: { Reflation: 2.5, Stagflation: 2.5 }, themes: ["commodities"], baseWhy: "The inflation-impulse basket without single-commodity risk; K-1-free roll-optimized carry.", invalidation: "Inflation impulse breaking down (breakevens −20bp/quarter)." },
];

export function buildTorqueList(
  signals: Signal[],
  regime: RegimeState,
  composite: number,
  pulse: NewsPulse
): TorqueList {
  const liquidity = sig(signals, "liquidity");
  const credit = sig(signals, "credit");
  const curve = sig(signals, "curve");
  const growth = sig(signals, "growth");
  const inflation = sig(signals, "inflation");
  const realRates = sig(signals, "realRates");
  const dollar = sig(signals, "dollar");
  const vol = sig(signals, "volatility");
  const energyTax = sig(signals, "energyTax");

  const scored = TORQUE_LIBRARY.map((c) => {
    let score = (c.affinity[regime.name] ?? 0.5) * 2 + c.torque * 0.3;
    const extras: string[] = [];
    const has = (t: Theme) => c.themes.includes(t);

    if (has("energy")) {
      // energyTax goes negative when oil rips YoY — that's a POSITIVE for energy equities
      score += -energyTax * 0.5 + pulse.energy * 1.0 + inflation * 0.4;
      if (pulse.energy > 0.8) extras.push("wire supply-shock boost");
    }
    if (has("copper") || has("commodities")) {
      score += growth * 0.7 + inflation * 0.3;
      if (growth > 1) extras.push("growth impulse hot");
    }
    if (has("smallcap") || has("banks")) {
      score += credit * 0.8 + liquidity * 0.5 - pulse.riskOff * 0.8;
      if (curve <= -1.25) score -= 1.5; // bull steepener kills the most cyclical equity
    }
    if (has("growth") || has("semis")) {
      score += liquidity * 0.6 + realRates * 0.7 - inflation * 0.4 + vol * 0.2;
      if (realRates <= -1) extras.push("⚠ rising reals headwind");
    }
    if (has("goldminers") || has("gold") || has("silver")) {
      score += pulse.riskOff * 0.7 + realRates * 0.4 + inflation * 0.3;
      if (pulse.riskOff > 0.8) extras.push("wire risk-off bid");
    }
    if (has("duration")) {
      score += -inflation * 0.8 + (curve <= -1.25 ? 2 : 0) + (growth < 0 ? -growth * 0.5 : -0.3);
      if (curve <= -1.25) extras.push("bull-steepener trigger");
    }
    if (has("em")) {
      score += dollar * 0.9 + growth * 0.4;
      if (dollar <= -1) extras.push("⚠ dollar wrecking-ball");
    }
    if (has("defense")) {
      score += pulse.riskOff * 1.1;
      if (pulse.riskOff > 0.8) extras.push("geopolitical pulse");
    }
    if (has("uranium")) score += growth * 0.3 + inflation * 0.2;

    const why = extras.length ? `${c.baseWhy} [${extras.join("; ")}]` : c.baseWhy;
    return { c, score, why };
  }).sort((a, b) => b.score - a.score);

  // A hostile tape earns a shorter list — fewer things are actually worth buying.
  let count = 10;
  let trimmedBy: string | undefined;
  if (credit <= -1.25) {
    count = 6;
    trimmedBy = "credit stress — HY spreads widening fast, list cut to the names that survive a spread cycle";
  } else if (pulse.riskOff > 1.2) {
    count = 6;
    trimmedBy = "hot wire — risk-off pulse elevated, torque list trimmed until the tape settles";
  } else if (composite <= -30) {
    count = 5;
    trimmedBy = "composite deeply risk-off — minimum list, defensives and convexity only";
  }

  const ideas: TorqueIdea[] = scored.slice(0, count).map((s, i) => ({
    rank: i + 1,
    ticker: s.c.ticker,
    name: s.c.name,
    vehicle: s.c.vehicle,
    torque: s.c.torque,
    score: Math.round(s.score * 100) / 100,
    leveredAlt: s.c.leveredAlt,
    why: s.why,
    invalidation: s.c.invalidation,
  }));

  return { ideas, trimmedBy };
}
