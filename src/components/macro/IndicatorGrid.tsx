"use client";

import type { IndicatorReading, Signal } from "@/lib/macro/types";
import { Sparkline } from "./Sparkline";

// Indicators where a rising line is a headwind for risk assets — flips spark color.
const INVERTED = new Set(["hyOas", "igOas", "vix", "nfci", "dollar", "rrp", "tga", "real10"]);

function fmtValue(r: IndicatorReading): string {
  const v = r.value;
  switch (r.unit) {
    case "$B":
      return v >= 1000 ? `$${(v / 1000).toFixed(2)}T` : `$${v.toFixed(0)}B`;
    case "%":
      return `${v.toFixed(2)}%`;
    case "$/bbl":
    case "$/MMBtu":
      return `$${v.toFixed(2)}`;
    case "ratio":
      return v.toFixed(2);
    default:
      return v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v.toFixed(2);
  }
}

function fmtChange(r: IndicatorReading, chg: number | undefined): string {
  if (chg === undefined) return "—";
  const sign = chg >= 0 ? "+" : "";
  if (r.unit === "%") return `${sign}${(chg * 100).toFixed(0)}bp`;
  if (r.unit === "$B") return `${sign}$${chg.toFixed(0)}B`;
  return `${sign}${chg.toFixed(2)}`;
}

export function IndicatorCard({ r }: { r: IndicatorReading }) {
  const positiveIsGood = !INVERTED.has(r.key);
  const chg = r.change20d;
  const chgGood = chg !== undefined ? (chg >= 0) === positiveIsGood : true;
  return (
    <div className="rounded-lg border border-slate-800 bg-[#10151e] p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[10px] uppercase tracking-wider text-slate-500" title={r.label}>
            {r.label}
          </div>
          <div className="mt-0.5 font-mono text-lg leading-tight text-slate-100">{fmtValue(r)}</div>
          <div className={`font-mono text-[11px] ${chgGood ? "text-emerald-400" : "text-rose-400"}`}>
            {fmtChange(r, chg)} <span className="text-slate-600">20d</span>
            {r.zScore1y !== undefined && (
              <span className="ml-1.5 text-slate-500" title="z-score vs trailing year">
                z {r.zScore1y >= 0 ? "+" : ""}
                {r.zScore1y.toFixed(1)}
              </span>
            )}
          </div>
        </div>
        {r.source === "simulated" && (
          <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1 py-px text-[9px] font-mono text-amber-300">
            SIM
          </span>
        )}
      </div>
      <div className="mt-2">
        <Sparkline points={r.spark} width={170} height={34} positiveIsGood={positiveIsGood} />
      </div>
    </div>
  );
}

function scoreColor(score: number): string {
  if (score >= 0.75) return "text-emerald-300";
  if (score >= 0.25) return "text-emerald-400/80";
  if (score > -0.25) return "text-slate-400";
  if (score > -0.75) return "text-amber-400";
  return "text-rose-400";
}

function scoreBar(score: number): { width: string; cls: string; side: "l" | "r" } {
  const pct = Math.min(100, Math.abs(score) / 2 * 100);
  return {
    width: `${pct / 2}%`,
    cls: score >= 0 ? "bg-emerald-500/70" : "bg-rose-500/70",
    side: score >= 0 ? "r" : "l",
  };
}

export function SignalTable({ signals }: { signals: Signal[] }) {
  const sorted = [...signals].sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
  return (
    <section className="rounded-lg border border-slate-800 bg-[#10151e]">
      <header className="border-b border-slate-800 px-4 py-3">
        <h2 className="text-sm font-semibold tracking-wide text-slate-200">SIGNAL STACK</h2>
        <p className="text-[11px] text-slate-500">
          −2 (max headwind) to +2 (max tailwind), weighted into the composite. Inflation scores its own impulse.
        </p>
      </header>
      <ul className="divide-y divide-slate-800/70">
        {sorted.map((s) => {
          const bar = scoreBar(s.key === "inflation" ? -s.score : s.score);
          return (
            <li key={s.key} className="group px-4 py-2.5">
              <div className="flex items-center gap-3">
                <span className="w-40 shrink-0 text-[12px] text-slate-300">{s.label}</span>
                <div className="relative h-1.5 flex-1 rounded bg-slate-800">
                  <div className="absolute left-1/2 top-[-2px] h-2.5 w-px bg-slate-600" />
                  <div
                    className={`absolute top-0 h-1.5 rounded ${bar.cls}`}
                    style={
                      bar.side === "r"
                        ? { left: "50%", width: bar.width }
                        : { right: "50%", width: bar.width }
                    }
                  />
                </div>
                <span className={`w-12 shrink-0 text-right font-mono text-[12px] ${scoreColor(s.key === "inflation" ? -s.score : s.score)}`}>
                  {s.score >= 0 ? "+" : ""}
                  {s.score.toFixed(2)}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{s.headline}</p>
              <p className="mt-1 hidden text-[11px] leading-relaxed text-slate-400 group-hover:block">
                {s.detail}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
