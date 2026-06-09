"use client";

import { useState } from "react";

const NOTES: { title: string; body: string }[] = [
  {
    title: "Net liquidity beats the Fed funds rate",
    body: "Since 2020, S&P direction has tracked Fed balance sheet − TGA − RRP far better than the policy rate. QT fully offset by RRP drain isn't tightening for markets; a TGA rebuild after a debt-ceiling deal is tightening even with the Fed on hold. Watch the weekly H.4.1, not the press conference.",
  },
  {
    title: "Credit is the tell",
    body: "High-yield spreads widen before equity indices break — credit investors get paid for being early, equity investors for being optimistic. HY OAS +40bp in a month while the index makes highs is the divergence you never fade. The reverse also holds: equity panics that credit ignores are buyable.",
  },
  {
    title: "Inversion warns, re-steepening triggers",
    body: "The economy doesn't break while the curve is inverted — it breaks when the curve un-inverts because the front end collapses (cuts being priced on growth fear). Distinguish bull steepening (2y falling — recession onset: 2001, 2008, 2020) from bear steepening (10y rising — term premium/supply problem, the 'no hiding place' tape).",
  },
  {
    title: "Copper/gold is the market's growth vote",
    body: "Copper is pure industrial demand; gold is pure fear-plus-liquidity. Their ratio normally tracks the 10y yield tightly. When copper/gold falls while yields rise (or vice versa), one market is wrong — the convergence is one of the cleaner macro trades available.",
  },
  {
    title: "The dollar smile",
    body: "USD rallies at both extremes: US outgrowing the world (capital inflow) and global crisis (dollar shortage). It only sells off in synchronized global expansion. A fast dollar rally is a margin call on the ~$13T of offshore dollar debt — pace matters more than level.",
  },
  {
    title: "Real yields, not nominal, set the bar",
    body: "Gold, unprofitable growth, and long-duration assets price off TIPS yields. Nominal yields rising with breakevens (reflation) is survivable; real yields rising alone (hawkish repricing) is the wrecking ball. Corollary: gold rallying through rising real yields means the official sector (central banks) is the bid — respect it.",
  },
  {
    title: "Oil +40% YoY is a tax, not an investment theme",
    body: "Nearly every post-war US recession was preceded by an oil shock. Energy spend is non-discretionary, so the price spike functions as a tax that lands precisely when the Fed can't ease against it (it's inflationary). Oil up on demand = reflation; oil up on supply = stagflation. Same chart, opposite trade.",
  },
  {
    title: "Surprise moves markets, not levels",
    body: "CPI at 3% is bullish if consensus was 3.2% and bearish if it was 2.8%. Trade the gap to expectations and the second derivative (is the trend accelerating?). The 30-minute repricing in 2y yields and SOFR futures after a print is the market's verdict — more honest than any commentary.",
  },
  {
    title: "Conditions are reflexive — fade the extremes",
    body: "The Fed responds to financial conditions, and conditions respond to the Fed. Very loose conditions (NFCI deeply negative, VIX low, spreads tight) invite hawkish pushback; very tight conditions force the pivot. Positioning with the extreme is picking up pennies in front of the reaction function.",
  },
  {
    title: "Auctions are the new Fed meetings",
    body: "In a 6%+ deficit world, Treasury supply matters as much as Fed policy. Tailing 10y/30y auctions (weak demand) push term premium up, which compresses equity multiples and hits TLT simultaneously — gold is the asset that hedges that specific failure mode. Quarterly refunding announcements move markets like FOMC used to.",
  },
  {
    title: "Vol is a flow, not just a gauge",
    body: "Sub-14 VIX mechanically raises exposure for vol-target funds, risk parity, and CTAs — leverage builds quietly. A vol spike forces them all to sell at once regardless of fundamentals (Feb 2018, Aug 2024). Low vol isn't safety; it's stored energy.",
  },
  {
    title: "Liquidity has a calendar",
    body: "Quarter-end: dealers shrink balance sheets, repo tightens, liquidity dries up. Mid-month US tax dates drain TGA's counterpart. OPEX pins indices then releases them. Quarterly refunding sets the duration tone. The same news lands differently depending on where the calendar liquidity is.",
  },
];

export function EdgeNotes() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section className="rounded-lg border border-slate-800 bg-[#10151e]">
      <header className="border-b border-slate-800 px-4 py-3">
        <h2 className="text-sm font-semibold tracking-wide text-slate-200">THE EDGE — FRAMEWORKS THIS MODEL ENCODES</h2>
        <p className="text-[11px] text-slate-500">
          The things that separate macro tourists from desks. Each one is wired into the signal stack above.
        </p>
      </header>
      <ul className="divide-y divide-slate-800/70">
        {NOTES.map((n, i) => (
          <li key={n.title}>
            <button
              className="flex w-full items-center justify-between px-4 py-2.5 text-left hover:bg-slate-800/30"
              onClick={() => setOpen(open === i ? null : i)}
            >
              <span className="text-[12px] font-medium text-slate-300">
                <span className="mr-2 font-mono text-sky-500">{String(i + 1).padStart(2, "0")}</span>
                {n.title}
              </span>
              <span className="font-mono text-slate-600">{open === i ? "−" : "+"}</span>
            </button>
            {open === i && (
              <p className="px-4 pb-3 pl-11 text-[11.5px] leading-relaxed text-slate-400">{n.body}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
