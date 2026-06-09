"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { MacroSnapshot, NewsItem, NewsPulse } from "@/lib/macro/types";
import { buildPositionBook, buildTorqueList } from "@/lib/macro/positions";
import { TorqueList } from "./TorqueList";
import { pulseCompositeAdjustment } from "@/lib/macro/news-interpreter";
import { clamp } from "@/lib/macro/indicators";
import { CompositeGauge, YieldCurveChart } from "./Sparkline";
import { IndicatorCard, SignalTable } from "./IndicatorGrid";
import { NewsWire } from "./NewsWire";
import { PositionPanel } from "./PositionPanel";
import { EdgeNotes } from "./EdgeNotes";

const SERIES_POLL_MS = 5 * 60 * 1000;
const NEWS_POLL_MS = 60 * 1000;

interface NewsResponse {
  items: NewsItem[];
  pulse: NewsPulse;
  pulseAdjustment: number;
}

const REGIME_STYLE: Record<string, string> = {
  Goldilocks: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300",
  Reflation: "border-sky-500/50 bg-sky-500/10 text-sky-300",
  Stagflation: "border-amber-500/50 bg-amber-500/10 text-amber-300",
  "Deflationary Bust": "border-rose-500/50 bg-rose-500/10 text-rose-300",
  Transitional: "border-slate-500/50 bg-slate-500/10 text-slate-300",
};

export function MacroDashboard() {
  const [snapshot, setSnapshot] = useState<MacroSnapshot | null>(null);
  const [news, setNews] = useState<NewsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastTick, setLastTick] = useState<Date | null>(null);

  const loadSeries = useCallback(async () => {
    try {
      const res = await fetch("/api/macro/series");
      if (!res.ok) throw new Error(`series ${res.status}`);
      setSnapshot(await res.json());
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const loadNews = useCallback(async () => {
    try {
      const res = await fetch("/api/macro/news");
      if (!res.ok) throw new Error(`news ${res.status}`);
      setNews(await res.json());
      setLastTick(new Date());
    } catch {
      // keep last good wire
    }
  }, []);

  useEffect(() => {
    loadSeries();
    loadNews();
    const s = setInterval(loadSeries, SERIES_POLL_MS);
    const n = setInterval(loadNews, NEWS_POLL_MS);
    return () => {
      clearInterval(s);
      clearInterval(n);
    };
  }, [loadSeries, loadNews]);

  const adjustedComposite = useMemo(() => {
    if (!snapshot) return 0;
    const adj = news ? pulseCompositeAdjustment(news.pulse) : 0;
    return clamp(snapshot.composite + adj, -100, 100);
  }, [snapshot, news]);

  const book = useMemo(() => {
    if (!snapshot) return null;
    const pulse: NewsPulse =
      news?.pulse ?? { policy: 0, growth: 0, riskOff: 0, energy: 0, itemsConsidered: 0 };
    return buildPositionBook(snapshot.signals, snapshot.regime, adjustedComposite, pulse);
  }, [snapshot, news, adjustedComposite]);

  const torque = useMemo(() => {
    if (!snapshot) return null;
    const pulse: NewsPulse =
      news?.pulse ?? { policy: 0, growth: 0, riskOff: 0, energy: 0, itemsConsidered: 0 };
    return buildTorqueList(snapshot.signals, snapshot.regime, adjustedComposite, pulse);
  }, [snapshot, news, adjustedComposite]);

  if (error && !snapshot) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0f16] text-slate-400">
        <div className="text-center">
          <p className="text-sm">Failed to load macro data.</p>
          <p className="mt-1 font-mono text-xs text-slate-600">{error}</p>
          <button
            onClick={loadSeries}
            className="mt-4 rounded border border-slate-700 px-4 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0b0f16]">
        <div className="text-center">
          <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-slate-700 border-t-sky-400" />
          <p className="mt-3 font-mono text-xs text-slate-500">PULLING FRED / WIRES…</p>
        </div>
      </div>
    );
  }

  const regimeCls = REGIME_STYLE[snapshot.regime.name] ?? REGIME_STYLE.Transitional;
  const liveData = snapshot.sources.fred === "live";

  // Indicator display ordering: liquidity block, credit/rates, then the rest.
  const order = [
    "netLiquidity", "rrp", "tga", "hyOas",
    "t10y3m", "t10y2y", "real10", "breakeven10",
    "dollar", "vix", "nfci", "spx",
    "wti", "natgas", "copperGold", "igOas",
  ];
  const indicators = [...snapshot.indicators].sort(
    (a, b) => order.indexOf(a.key) - order.indexOf(b.key)
  );

  return (
    <div className="min-h-screen bg-[#0b0f16] px-4 py-5 text-slate-200 lg:px-8">
      {/* header */}
      <header className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100">
            MACRO<span className="text-sky-400">EDGE</span>
          </h1>
          <p className="text-[11px] text-slate-500">
            US market regime · liquidity · wire interpretation
          </p>
        </div>

        <div className={`rounded-lg border px-4 py-2 ${regimeCls}`}>
          <div className="text-[10px] uppercase tracking-wider opacity-70">Regime</div>
          <div className="text-base font-bold leading-tight">{snapshot.regime.name}</div>
          <div className="font-mono text-[10px] opacity-70">
            G {snapshot.regime.growthImpulse >= 0 ? "+" : ""}{snapshot.regime.growthImpulse} · I{" "}
            {snapshot.regime.inflationImpulse >= 0 ? "+" : ""}{snapshot.regime.inflationImpulse} · conf{" "}
            {(snapshot.regime.confidence * 100).toFixed(0)}%
          </div>
        </div>

        <div>
          <div className="flex items-baseline gap-2">
            <span className="text-[10px] uppercase tracking-wider text-slate-500">Composite</span>
            <span className={`font-mono text-2xl font-bold ${adjustedComposite >= 10 ? "text-emerald-300" : adjustedComposite <= -10 ? "text-rose-300" : "text-slate-300"}`}>
              {adjustedComposite >= 0 ? "+" : ""}{adjustedComposite}
            </span>
            {news && pulseCompositeAdjustment(news.pulse) !== 0 && (
              <span className="font-mono text-[10px] text-slate-500">
                (base {snapshot.composite >= 0 ? "+" : ""}{snapshot.composite}, wire{" "}
                {pulseCompositeAdjustment(news.pulse) >= 0 ? "+" : ""}{pulseCompositeAdjustment(news.pulse)})
              </span>
            )}
          </div>
          <CompositeGauge value={adjustedComposite} />
        </div>

        <div className="ml-auto text-right">
          <div className="flex items-center justify-end gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${liveData ? "bg-emerald-400" : "bg-amber-400"}`} />
            <span className="font-mono text-[10px] text-slate-500">
              {liveData ? "FRED LIVE" : "SIMULATED DATA"}
            </span>
          </div>
          <div className="font-mono text-[10px] text-slate-600">
            wire tick {lastTick ? lastTick.toLocaleTimeString() : "—"}
          </div>
          <div className="font-mono text-[10px] text-slate-600">
            snapshot {new Date(snapshot.asOf).toLocaleTimeString()}
          </div>
        </div>
      </header>

      <p className="mb-4 rounded border border-slate-800 bg-slate-900/40 px-3 py-2 text-[11px] leading-relaxed text-slate-400">
        {snapshot.regime.description}
      </p>

      {torque && (
        <div className="mb-4">
          <TorqueList data={torque} />
        </div>
      )}

      {/* main grid */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {/* left 2/3: indicators + signals + positions */}
        <div className="space-y-4 xl:col-span-2">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {indicators.map((r) => (
              <IndicatorCard key={r.key} r={r} />
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SignalTable signals={snapshot.signals} />
            <div className="space-y-4">
              <section className="rounded-lg border border-slate-800 bg-[#10151e] p-4">
                <h2 className="mb-2 text-sm font-semibold tracking-wide text-slate-200">
                  TREASURY CURVE
                </h2>
                <YieldCurveChart curve={snapshot.yieldCurve} />
                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                  Watch the shape change, not the level: bull steepening (front end collapsing) has
                  marked recession onset; bear steepening (long end rising) is the term-premium tape
                  where neither stocks nor bonds hide.
                </p>
              </section>
              {book && <PositionPanel book={book} />}
            </div>
          </div>

          <EdgeNotes />
        </div>

        {/* right 1/3: news wire */}
        <div className="xl:sticky xl:top-5 xl:h-[calc(100vh-2.5rem)]">
          <NewsWire items={news?.items ?? []} pulse={news?.pulse ?? null} />
        </div>
      </div>
    </div>
  );
}
