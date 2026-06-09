// Rule-based real-time headline interpretation. Pure and unit-testable.
//
// Design notes (this is where the edge is, not in the keywords themselves):
// - Markets move on SURPRISE vs. consensus, not on levels. The lexicons key on
//   surprise language ("hotter than expected", "unexpectedly") and magnitude
//   language ("surges", "plunges"), not on the mere presence of a topic.
// - "Good news is bad news" when the binding constraint is the Fed: a strong
//   payrolls print is scored as a duration negative first and an equity
//   positive only weakly — the equity read resolves through the rates channel.
// - Output is per-asset impact (-2..+2) so the position engine can consume the
//   wire as a time-decayed pulse rather than reacting to single headlines.

import type {
  AssetImpacts,
  NewsInterpretation,
  NewsItem,
  NewsPulse,
  Stance,
} from "./types";

const Z: AssetImpacts = { equities: 0, duration: 0, usd: 0, gold: 0, oil: 0 };

function impacts(partial: Partial<AssetImpacts>): AssetImpacts {
  return { ...Z, ...partial };
}

function scale(a: AssetImpacts, k: number): AssetImpacts {
  return {
    equities: a.equities * k,
    duration: a.duration * k,
    usd: a.usd * k,
    gold: a.gold * k,
    oil: a.oil * k,
  };
}

function add(a: AssetImpacts, b: AssetImpacts): AssetImpacts {
  return {
    equities: a.equities + b.equities,
    duration: a.duration + b.duration,
    usd: a.usd + b.usd,
    gold: a.gold + b.gold,
    oil: a.oil + b.oil,
  };
}

function clampImpacts(a: AssetImpacts): AssetImpacts {
  const c = (x: number) => Math.min(2, Math.max(-2, Math.round(x * 10) / 10));
  return { equities: c(a.equities), duration: c(a.duration), usd: c(a.usd), gold: c(a.gold), oil: c(a.oil) };
}

// ---------------- lexicons ----------------

const HAWKISH =
  /\b(hawkish|higher for longer|rate hikes?|raises? rates?|hike rates?|tighten(s|ing)?|hotter[ -]than[ -]expected|above (expectations|forecasts?|consensus)|sticky inflation|inflation (accelerat|jump|surg|spik|re[- ]?ignit)|fewer cuts?|pushes? back on cuts?|no rush to cut|restrictive for longer|upside inflation surprise)/i;

const DOVISH =
  /\b(dovish|rate cuts?|cuts? rates?|cutting rates?|pause[sd]?|skip|cooler[ -]than[ -]expected|below (expectations|forecasts?|consensus)|inflation (slows?|cools?|eases?|moderates?|falls?)|disinflation|soft landing|pivot|easing cycle|more cuts|qt taper|ends? quantitative tightening|balance sheet runoff slow)/i;

const GROWTH_POS =
  /\b(beats?( expectations| estimates| forecasts?)?|stronger[ -]than[ -]expected|tops? (estimates|forecasts?|expectations)|expands?|accelerat(es|ing)|jobs? (surge|boom|growth)|payrolls (surge|jump|top)|gdp (grows|expands|tops)|pmi (rises|jumps|expands)|retail sales (rise|jump|beat)|record (profits?|earnings)|upbeat|resilient (economy|consumer))/i;

const GROWTH_NEG =
  /\b(miss(es|ing)?( expectations| estimates| forecasts?)?|weaker[ -]than[ -]expected|contracts?|recession|slowdown|slumps?|plunges?|tumbles?|falls? short|layoffs?|job cuts|jobless claims (rise|jump|surge)|unemployment (rises?|jumps?|climbs?)|gdp (shrinks|contracts|miss(es)?)|pmi (falls|contracts|drops)|retail sales (fall|drop|miss)|guidance cut|profit warning|bankruptc|downturn)/i;

const MAGNITUDE =
  /\b(soars?|plunges?|surges?|crashes?|collapses?|emergency|shock|record|historic|unprecedented|spikes?|tumbles?|cratering|halted)\b/i;

const SURPRISE = /\b(unexpected(ly)?|surprise[sd]?|stuns?|shocks?|abrupt)/i;

// ---------------- topic rules ----------------

interface TopicRule {
  topic: string;
  test: RegExp;
  baseImportance: 1 | 2 | 3;
  interpret: (title: string) => {
    stance: Stance;
    impacts: AssetImpacts;
    summary: string;
    reaction: string;
  } | null;
}

const RULES: TopicRule[] = [
  {
    topic: "fed-policy",
    test: /\b(fed|fomc|powell|federal reserve|jackson hole|fed minutes|dot plot|fed officials?|fed governor|fed president|waller|williams|jefferson)\b/i,
    baseImportance: 3,
    interpret: (t) => {
      if (HAWKISH.test(t))
        return {
          stance: "hawkish",
          impacts: impacts({ equities: -1.5, duration: -1.5, usd: 1.5, gold: -1, oil: -0.5 }),
          summary: "Hawkish Fed signal — repricing of the policy path pressures duration and equity multiples, supports USD.",
          reaction: "Trim duration adds and rate-sensitive longs; let 2y yields and HY spreads confirm before de-risking equities further.",
        };
      if (DOVISH.test(t))
        return {
          stance: "dovish",
          impacts: impacts({ equities: 1.5, duration: 1.5, usd: -1.5, gold: 1, oil: 0.5 }),
          summary: "Dovish Fed signal — easier policy path supports duration, gold and risk; pressures USD.",
          reaction: "Add duration / quality growth on the signal; the cleanest expression is the front end (2y) rather than equities.",
        };
      return {
        stance: "neutral",
        impacts: Z,
        summary: "Fed communication without a clear directional skew — watch the 2y yield for the market's verdict.",
        reaction: "No action on the headline; the 30-minute repricing in SOFR futures is the real signal.",
      };
    },
  },
  {
    topic: "inflation-data",
    test: /\b(cpi|pce|ppi|core inflation|inflation (data|report|print|reading)|consumer prices?|producer prices?)\b/i,
    baseImportance: 3,
    interpret: (t) => {
      if (HAWKISH.test(t) || /\b(hot|rises? more|jumps?|accelerat)/i.test(t))
        return {
          stance: "hawkish",
          impacts: impacts({ equities: -1.5, duration: -2, usd: 1.5, gold: -0.5, oil: 0 }),
          summary: "Hot inflation print — cuts priced out, real yields up. Duration takes the direct hit; long-duration equities follow.",
          reaction: "Reduce long-duration exposure (bonds AND unprofitable growth); TIPS over nominals; recheck breakevens in 48h for pass-through.",
        };
      if (DOVISH.test(t) || /\b(cool|slows?|eases?|moderates?|falls?)/i.test(t))
        return {
          stance: "dovish",
          impacts: impacts({ equities: 1.5, duration: 2, usd: -1.5, gold: 0.5 }),
          summary: "Cool inflation print — disinflation restores the Fed put. Duration and equity multiples both benefit.",
          reaction: "The everything-rally setup: add duration and quality growth; small caps benefit most if credit confirms.",
        };
      return null;
    },
  },
  {
    topic: "labor-market",
    test: /\b(payrolls?|nonfarm|jobs report|jobless claims|unemployment( rate)?|labor market|hiring|jolts|wage growth)\b/i,
    baseImportance: 2,
    interpret: (t) => {
      if (GROWTH_POS.test(t))
        return {
          stance: "growth-positive",
          impacts: impacts({ equities: 0.5, duration: -1.5, usd: 0.8, gold: -0.5 }),
          summary: "Strong labor data — good for earnings, bad for the cut path. Net equity read resolves through the rates channel.",
          reaction: "Good news can be bad news here: if 10y yields rise >10bp on this, fade the equity pop; if yields shrug, it's genuinely bullish.",
        };
      if (GROWTH_NEG.test(t))
        return {
          stance: "growth-negative",
          impacts: impacts({ equities: -0.8, duration: 1.5, usd: -0.5, gold: 0.5 }),
          summary: "Labor market softening — cuts get priced, but the reason matters. Early softening is 'bad news is good news'; persistent softening is just bad news.",
          reaction: "First soft print: buy the duration, hold the equities. Second and third in a row: the regime is changing — rotate to defensives.",
        };
      return null;
    },
  },
  {
    topic: "growth-data",
    test: /\b(gdp|ism|pmi|retail sales|industrial production|durable goods|consumer (confidence|sentiment)|housing starts|factory orders)\b/i,
    baseImportance: 2,
    interpret: (t) => {
      if (GROWTH_POS.test(t))
        return {
          stance: "growth-positive",
          impacts: impacts({ equities: 1, duration: -0.8, usd: 0.5, oil: 0.5 }),
          summary: "Upside growth surprise — supports cyclicals and commodities over defensives.",
          reaction: "Express through cyclical/defensive ratio (e.g. industrials over staples) rather than index beta.",
        };
      if (GROWTH_NEG.test(t))
        return {
          stance: "growth-negative",
          impacts: impacts({ equities: -1, duration: 1, usd: -0.3, oil: -0.5 }),
          summary: "Downside growth surprise — cyclicals lag, duration bid.",
          reaction: "One print is noise; check whether copper/gold and credit spreads confirm before repositioning.",
        };
      return null;
    },
  },
  {
    topic: "geopolitics",
    test: /\b(war|strikes?|attacks?|missile|drone|escalat|invasion|hormuz|red sea|sanctions?|military|conflict|ceasefire|truce|israel|iran|russia|ukraine|taiwan)\b/i,
    baseImportance: 2,
    interpret: (t) => {
      if (/\b(ceasefire|truce|de-?escalat|peace|deal reached|agreement)\b/i.test(t))
        return {
          stance: "risk-on",
          impacts: impacts({ equities: 0.8, duration: -0.3, usd: -0.5, gold: -1, oil: -1.2 }),
          summary: "De-escalation — geopolitical risk premium comes out of oil and gold.",
          reaction: "Fade crisis hedges; energy longs predicated on the supply-risk premium need re-underwriting.",
        };
      return {
        stance: "risk-off",
        impacts: impacts({ equities: -1.2, duration: 0.8, usd: 1, gold: 1.5, oil: 1.5 }),
        summary: "Geopolitical escalation — classic risk-off with an energy-supply kicker: gold, USD, oil up; equities down.",
        reaction: "Geopolitical selloffs without a credit event have historically been buys within weeks — unless oil stays up 15%+, which converts it into a macro shock.",
      };
    },
  },
  {
    topic: "energy-supply",
    test: /\b(opec|oil (output|production|supply|inventor)|crude (inventories|stockpiles?)|spr|production (cut|increase|quota)|rig count|refinery|natural gas (storage|supply)|lng)\b/i,
    baseImportance: 2,
    interpret: (t) => {
      if (/\b(cuts?|reduc|draw|outage|disruption|halts?|extends? cuts?)\b/i.test(t))
        return {
          stance: "neutral",
          impacts: impacts({ oil: 1.5, equities: -0.3, duration: -0.3 }),
          summary: "Supply-side tightening in energy — bullish crude, hawkish at the margin for breakevens.",
          reaction: "Energy equities over crude futures for the carry; watch the breakeven pass-through into the Fed path.",
        };
      if (/\b(increase|raise|boost|build|surplus|ramp)\b/i.test(t))
        return {
          stance: "neutral",
          impacts: impacts({ oil: -1.2, equities: 0.3, duration: 0.3 }),
          summary: "Supply loosening in energy — disinflationary at the margin.",
          reaction: "Energy-driven disinflation widens the Fed's room to cut: modest tailwind for duration.",
        };
      return null;
    },
  },
  {
    topic: "treasury-supply",
    test: /\b(treasury auction|refunding|bond auction|10-year auction|30-year auction|auction (tails?|stops)|debt (issuance|sales)|coupon issuance)\b/i,
    baseImportance: 2,
    interpret: (t) => {
      if (/\b(weak|tails?|poor|soft|tepid)\b/i.test(t))
        return {
          stance: "risk-off",
          impacts: impacts({ duration: -1.5, equities: -0.8, usd: 0.3, gold: 0.5 }),
          summary: "Weak Treasury auction — term-premium pressure. The 'who buys the debt?' trade hits bonds and equity multiples together.",
          reaction: "Bear-steepening risk: trim both long duration and high-multiple equities; gold is the hedge that works in this specific tape.",
        };
      if (/\b(strong|stops? through|solid|robust)\b/i.test(t))
        return {
          stance: "risk-on",
          impacts: impacts({ duration: 1, equities: 0.5 }),
          summary: "Strong Treasury auction — demand for duration intact, term-premium fears ease.",
          reaction: "Green light for duration adds; supply concerns were the overhang.",
        };
      return null;
    },
  },
  {
    topic: "credit-event",
    test: /\b(defaults?|downgrades?|bank (failure|collapse|run)|contagion|bailout|credit (crunch|event|stress)|liquidity crisis|insolven|chapter 11|miss(es|ed) payment|commercial real estate)\b/i,
    baseImportance: 3,
    interpret: (t) => {
      // "averting default" etc. is the absence of a credit event — let the
      // fiscal/other rules carry the read instead.
      if (/\b(avert(s|ed|ing)?|avoids?|prevent(s|ed)?|resolved?|rules? out) (a )?default/i.test(t) || /default averted/i.test(t)) return null;
      return {
      stance: "risk-off",
      impacts: impacts({ equities: -2, duration: 1.5, usd: 1, gold: 1 }),
      summary: "Credit stress headline — the one category you never fade on day one. Flight to quality: duration, USD, gold.",
      reaction: "De-gross first, analyze second. Watch FRA-OIS / HY OAS for systemic confirmation; single-name stress that doesn't widen the index is idiosyncratic.",
      };
    },
  },
  {
    topic: "china",
    test: /\b(china|chinese|pboc|beijing|yuan|renminbi|china (stimulus|property|gdp|pmi))\b/i,
    baseImportance: 2,
    interpret: (t) => {
      if (/\b(stimulus|easing|rate cut|support|boost|injects?)\b/i.test(t))
        return {
          stance: "growth-positive",
          impacts: impacts({ equities: 0.8, oil: 1, usd: -0.5, gold: 0.3, duration: -0.3 }),
          summary: "China stimulus — global reflation impulse: commodities and cyclicals benefit first.",
          reaction: "The cleanest US expressions are industrials, materials and energy; copper confirms or denies within days.",
        };
      if (GROWTH_NEG.test(t) || /\b(property crisis|deflation|weak demand)\b/i.test(t))
        return {
          stance: "growth-negative",
          impacts: impacts({ equities: -0.5, oil: -0.8, usd: 0.5, duration: 0.5 }),
          summary: "China weakness — global growth drag, disinflationary via commodities and goods prices.",
          reaction: "Headwind for materials/energy; mild tailwind for duration. US domestics over multinationals.",
        };
      return null;
    },
  },
  {
    topic: "trade-tariffs",
    test: /\b(tariffs?|trade (war|deal|talks|tensions?)|export (controls?|ban)|import (duties|taxes)|trade restrictions?)\b/i,
    baseImportance: 2,
    interpret: (t) => {
      if (/\b(deal|truce|agreement|suspends?|pauses?|rolls? back|exempt)/i.test(t))
        return {
          stance: "risk-on",
          impacts: impacts({ equities: 1.2, duration: -0.3, usd: -0.3 }),
          summary: "Trade de-escalation — removes a stagflationary tax (tariffs hit growth AND raise prices).",
          reaction: "Multinationals and semis lead the relief move; fade defensive crowding.",
        };
      return {
        stance: "risk-off",
        impacts: impacts({ equities: -1.2, duration: 0.3, usd: 0.5, gold: 0.5 }),
        summary: "Tariff escalation — stagflationary: growth down AND prices up, the combination the Fed can't fix.",
        reaction: "Don't expect a Fed rescue here — tariff shocks tie their hands. Domestics over importers; pricing-power names over volume names.",
      };
    },
  },
  {
    topic: "fiscal",
    test: /\b(government shutdown|debt ceiling|debt limit|budget (deal|fight|deficit)|fiscal|spending bill|continuing resolution|credit rating|treasury general account)\b/i,
    baseImportance: 2,
    interpret: (t) => {
      if (/\b(deal|resolved|passes|avert|agreement|raises? debt)\b/i.test(t))
        return {
          stance: "neutral",
          impacts: impacts({ equities: 0.3, duration: -0.5 }),
          summary: "Fiscal impasse resolved — but note: a debt-ceiling deal triggers a TGA rebuild, which DRAINS net liquidity for weeks after.",
          reaction: "Counterintuitive: the relief rally often fades as Treasury rebuilds its cash account. Watch the TGA balance, not the headline.",
        };
      return {
        stance: "risk-off",
        impacts: impacts({ equities: -0.5, duration: 0.3, gold: 0.3 }),
        summary: "Fiscal standoff — mild risk-off, but bill-market plumbing matters more than equities here.",
        reaction: "Low conviction either way; fiscal brinkmanship is noise until T-bill yields kink around the X-date.",
      };
    },
  },
  {
    topic: "earnings",
    test: /\b(earnings (season|beat|miss|report|warning)|guidance (cut|raise)|profit (margin|warning|outlook)|forecasts? (cut|raised?))\b/i,
    baseImportance: 1,
    interpret: (t) => {
      if (GROWTH_POS.test(t))
        return {
          stance: "growth-positive",
          impacts: impacts({ equities: 0.8 }),
          summary: "Earnings strength — micro confirms (or front-runs) the macro growth read.",
          reaction: "Breadth check: beats concentrated in megacaps are a narrower signal than they look.",
        };
      if (GROWTH_NEG.test(t))
        return {
          stance: "growth-negative",
          impacts: impacts({ equities: -0.8, duration: 0.3 }),
          summary: "Earnings deterioration — margins crack before payrolls do; this leads the labor data.",
          reaction: "Guidance cuts cluster: one bellwether warning usually precedes a sector-wide reset.",
        };
      return null;
    },
  },
];

// ---------------- main entry points ----------------

export function interpretHeadline(title: string): NewsInterpretation {
  const matched: { rule: TopicRule; out: NonNullable<ReturnType<TopicRule["interpret"]>> }[] = [];
  for (const rule of RULES) {
    if (rule.test.test(title)) {
      const out = rule.interpret(title);
      if (out) matched.push({ rule, out });
    }
  }

  if (!matched.length) {
    return {
      topics: [],
      stance: "neutral",
      importance: 0,
      impacts: Z,
      summary: "No clear macro channel — likely noise for index-level positioning.",
      reaction: "No action.",
    };
  }

  // Combine: average impacts across matched topics, take max importance.
  let combined = Z;
  for (const m of matched) combined = add(combined, m.out.impacts);
  combined = scale(combined, 1 / matched.length);

  let importance = Math.max(...matched.map((m) => m.rule.baseImportance)) as 1 | 2 | 3;
  let magnified = false;
  if (MAGNITUDE.test(title) || SURPRISE.test(title)) {
    combined = scale(combined, 1.35);
    if (importance < 3) importance = (importance + 1) as 1 | 2 | 3;
    magnified = true;
  }

  const primary = matched[0].out;
  return {
    topics: matched.map((m) => m.rule.topic),
    stance: primary.stance,
    importance,
    impacts: clampImpacts(combined),
    summary: magnified ? `${primary.summary} Surprise/magnitude language raises the weight.` : primary.summary,
    reaction: primary.reaction,
  };
}

/**
 * Time-decayed aggregate of the wire. Half-life default 4h: this morning's
 * CPI print still matters at lunch; yesterday's barely does.
 */
export function computeNewsPulse(
  items: NewsItem[],
  nowMs: number,
  halfLifeMinutes = 240
): NewsPulse {
  let policy = 0;
  let growth = 0;
  let riskOff = 0;
  let energy = 0;
  let considered = 0;

  for (const item of items) {
    const ageMin = (nowMs - Date.parse(item.publishedAt)) / 60000;
    if (!isFinite(ageMin) || ageMin < 0 || ageMin > halfLifeMinutes * 6) continue;
    const w = Math.pow(0.5, ageMin / halfLifeMinutes);
    const interp = item.interpretation;
    if (interp.importance === 0) continue;
    considered++;
    const imp = interp.importance / 3;
    if (interp.stance === "dovish") policy += w * imp;
    if (interp.stance === "hawkish") policy -= w * imp;
    if (interp.stance === "growth-positive") growth += w * imp;
    if (interp.stance === "growth-negative") growth -= w * imp;
    if (interp.stance === "risk-off") riskOff += w * imp;
    if (interp.stance === "risk-on") riskOff -= w * imp * 0.5;
    energy += w * interp.impacts.oil * 0.5;
  }

  return {
    policy: round2(policy),
    growth: round2(growth),
    riskOff: round2(Math.max(0, riskOff)),
    energy: round2(energy),
    itemsConsidered: considered,
  };
}

/** Composite adjustment from the wire, bounded so news can tilt but not dominate. */
export function pulseCompositeAdjustment(pulse: NewsPulse): number {
  const raw = pulse.policy * 4 + pulse.growth * 3 - pulse.riskOff * 5;
  return Math.round(Math.min(15, Math.max(-15, raw)));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
