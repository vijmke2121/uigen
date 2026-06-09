"use client";

import { useState } from "react";
import type { NewsItem, NewsPulse } from "@/lib/macro/types";

const STANCE_STYLE: Record<string, { label: string; cls: string }> = {
  hawkish: { label: "HAWKISH", cls: "bg-rose-500/15 text-rose-300 border-rose-500/30" },
  dovish: { label: "DOVISH", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  "growth-positive": { label: "GROWTH +", cls: "bg-sky-500/15 text-sky-300 border-sky-500/30" },
  "growth-negative": { label: "GROWTH −", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  "risk-off": { label: "RISK-OFF", cls: "bg-rose-500/15 text-rose-300 border-rose-500/30" },
  "risk-on": { label: "RISK-ON", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  neutral: { label: "NEUTRAL", cls: "bg-slate-500/15 text-slate-400 border-slate-500/30" },
};

function ImpactArrow({ label, v }: { label: string; v: number }) {
  if (v === 0) return null;
  const up = v > 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 font-mono text-[10px] ${
        up ? "text-emerald-400" : "text-rose-400"
      }`}
      title={`${label} ${up ? "positive" : "negative"} (${v})`}
    >
      {label}
      {up ? "↑" : "↓"}
      {Math.abs(v) >= 1.4 ? (up ? "↑" : "↓") : ""}
    </span>
  );
}

function ago(iso: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h${min % 60 ? ` ${min % 60}m` : ""}`;
  return `${Math.floor(h / 24)}d`;
}

export function NewsWire({ items, pulse }: { items: NewsItem[]; pulse: NewsPulse | null }) {
  const [highImpactOnly, setHighImpactOnly] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const visible = highImpactOnly
    ? items.filter((i) => i.interpretation.importance >= 2)
    : items;

  return (
    <section className="flex h-full flex-col rounded-lg border border-slate-800 bg-[#10151e]">
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
          <h2 className="text-sm font-semibold tracking-wide text-slate-200">NEWS WIRE</h2>
          {items[0]?.simulated && (
            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-mono text-amber-300">
              SIM
            </span>
          )}
        </div>
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-400">
          <input
            type="checkbox"
            checked={highImpactOnly}
            onChange={(e) => setHighImpactOnly(e.target.checked)}
            className="h-3 w-3 accent-sky-500"
          />
          High impact only
        </label>
      </header>

      {pulse && (
        <div className="grid grid-cols-4 gap-px border-b border-slate-800 bg-slate-800 text-center">
          {[
            { k: "Policy", v: pulse.policy, fmt: (v: number) => (v > 0.15 ? "Dovish" : v < -0.15 ? "Hawkish" : "Flat"), good: pulse.policy > 0 },
            { k: "Growth", v: pulse.growth, fmt: (v: number) => (v > 0.15 ? "Beats" : v < -0.15 ? "Misses" : "Flat"), good: pulse.growth > 0 },
            { k: "Risk-off", v: pulse.riskOff, fmt: (v: number) => (v > 0.8 ? "HOT" : v > 0.3 ? "Warm" : "Calm"), good: pulse.riskOff < 0.3 },
            { k: "Energy", v: pulse.energy, fmt: (v: number) => (v > 0.5 ? "Supply ↑" : v < -0.5 ? "Supply ↓" : "Quiet"), good: Math.abs(pulse.energy) < 0.5 },
          ].map((c) => (
            <div key={c.k} className="bg-[#10151e] px-2 py-2">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">{c.k}</div>
              <div className={`font-mono text-xs ${c.good ? "text-emerald-300" : "text-amber-300"}`}>
                {c.fmt(c.v)} <span className="text-slate-500">({c.v >= 0 ? "+" : ""}{c.v.toFixed(1)})</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <ol className="flex-1 divide-y divide-slate-800/70 overflow-y-auto">
        {visible.length === 0 && (
          <li className="px-4 py-6 text-center text-xs text-slate-500">No headlines match the filter.</li>
        )}
        {visible.map((item) => {
          const interp = item.interpretation;
          const stance = STANCE_STYLE[interp.stance] ?? STANCE_STYLE.neutral;
          const isOpen = expanded === item.id;
          return (
            <li key={item.id} className="px-4 py-2.5">
              <button
                className="block w-full text-left"
                onClick={() => setExpanded(isOpen ? null : item.id)}
              >
                <div className="flex items-baseline gap-2">
                  <span className="shrink-0 font-mono text-[10px] text-slate-500">{ago(item.publishedAt)}</span>
                  <span className={`text-[13px] leading-snug ${interp.importance >= 2 ? "text-slate-100" : "text-slate-400"}`}>
                    {item.title}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 pl-8">
                  <span className={`rounded border px-1.5 py-px text-[9px] font-semibold tracking-wider ${stance.cls}`}>
                    {stance.label}
                  </span>
                  {interp.importance >= 2 && (
                    <span className="font-mono text-[10px] text-amber-400">{"!".repeat(interp.importance)}</span>
                  )}
                  <ImpactArrow label="SPX" v={interp.impacts.equities} />
                  <ImpactArrow label="BONDS" v={interp.impacts.duration} />
                  <ImpactArrow label="USD" v={interp.impacts.usd} />
                  <ImpactArrow label="GOLD" v={interp.impacts.gold} />
                  <ImpactArrow label="OIL" v={interp.impacts.oil} />
                  <span className="ml-auto text-[10px] text-slate-600">{item.source}</span>
                </div>
              </button>
              {isOpen && interp.importance > 0 && (
                <div className="ml-8 mt-2 rounded border border-slate-700/60 bg-slate-900/60 p-2.5 text-[11px] leading-relaxed">
                  <p className="text-slate-300">{interp.summary}</p>
                  <p className="mt-1.5 text-sky-300">
                    <span className="font-semibold text-sky-400">Playbook: </span>
                    {interp.reaction}
                  </p>
                  {item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1.5 inline-block text-[10px] text-slate-500 underline hover:text-slate-300"
                    >
                      source →
                    </a>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
