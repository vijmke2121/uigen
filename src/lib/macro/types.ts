// Shared types for the macro intelligence dashboard.
// All scores are normalized to [-2, +2] unless noted; positive = tailwind for risk assets.

export interface SeriesPoint {
  date: string; // YYYY-MM-DD
  value: number;
}

export type SourceTag = "live" | "simulated";

export interface RawSeries {
  id: string;
  points: SeriesPoint[]; // ascending by date
  source: SourceTag;
}

export interface IndicatorReading {
  key: string;
  label: string;
  value: number;
  unit: string; // "$B", "$T", "%", "bp", "index", "$/bbl", "ratio"
  change5d?: number;
  change20d?: number;
  change60d?: number;
  zScore1y?: number;
  spark: SeriesPoint[];
  source: SourceTag;
}

export type SignalKey =
  | "liquidity"
  | "credit"
  | "curve"
  | "growth"
  | "inflation"
  | "realRates"
  | "dollar"
  | "volatility"
  | "conditions"
  | "energyTax";

export interface Signal {
  key: SignalKey;
  label: string;
  score: number; // -2..+2, + = risk-asset tailwind
  weight: number; // contribution weight to composite
  headline: string;
  detail: string;
}

export type RegimeName =
  | "Goldilocks"
  | "Reflation"
  | "Stagflation"
  | "Deflationary Bust"
  | "Transitional";

export interface RegimeState {
  name: RegimeName;
  growthImpulse: number; // -2..+2
  inflationImpulse: number; // -2..+2
  confidence: number; // 0..1
  description: string;
}

export interface YieldCurvePoint {
  tenor: string;
  years: number;
  yield: number;
}

export interface MacroSnapshot {
  asOf: string;
  sources: { fred: SourceTag; commodities: SourceTag };
  indicators: IndicatorReading[];
  signals: Signal[];
  regime: RegimeState;
  composite: number; // -100..+100 before news overlay
  yieldCurve: YieldCurvePoint[];
}

// ---------------- News ----------------

export type Stance =
  | "hawkish"
  | "dovish"
  | "growth-positive"
  | "growth-negative"
  | "risk-off"
  | "risk-on"
  | "neutral";

export interface AssetImpacts {
  equities: number;
  duration: number; // + = bond prices up / yields down
  usd: number;
  gold: number;
  oil: number;
}

export interface NewsInterpretation {
  topics: string[];
  stance: Stance;
  importance: 0 | 1 | 2 | 3;
  impacts: AssetImpacts;
  summary: string;
  reaction: string;
}

export interface NewsItem {
  id: string;
  title: string;
  source: string;
  url?: string;
  publishedAt: string; // ISO
  simulated: boolean;
  interpretation: NewsInterpretation;
}

export interface NewsPulse {
  policy: number; // + = dovish drift (risk tailwind), - = hawkish drift
  growth: number; // + = growth surprises positive
  riskOff: number; // >= 0, intensity of risk-off flow on the wire
  energy: number; // + = supply-shock pressure pushing oil up
  itemsConsidered: number;
}

// ---------------- Positions ----------------

export type Direction = "Overweight" | "Neutral" | "Underweight";

export interface PositionIdea {
  asset: string;
  proxy: string; // representative liquid proxy, e.g. an ETF ticker
  direction: Direction;
  conviction: 1 | 2 | 3 | 4 | 5;
  thesis: string[];
  invalidation: string;
}

export interface PositionBook {
  stance: string;
  riskBudget: number; // 0..100 suggested gross exposure vs. your normal
  positions: PositionIdea[];
  notes: string[];
  disclaimer: string;
}

// ---------------- Torque list (ranked buy tickers) ----------------

export interface TorqueIdea {
  rank: number;
  ticker: string;
  name: string;
  vehicle: "ETF" | "Stock";
  torque: 1 | 2 | 3 | 4 | 5; // beta/convexity to its theme
  score: number;
  leveredAlt?: string; // higher-octane expression for the same thesis
  why: string;
  invalidation: string;
}

export interface TorqueList {
  ideas: TorqueIdea[];
  trimmedBy?: string; // set when the environment cut the list short
}
