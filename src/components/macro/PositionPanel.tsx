"use client";

import type { PositionBook } from "@/lib/macro/types";

const DIR_STYLE: Record<string, string> = {
  Overweight: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  Neutral: "bg-slate-500/15 text-slate-300 border-slate-500/40",
  Underweight: "bg-rose-500/15 text-rose-300 border-rose-500/40",
};

export function PositionPanel({ book }: { book: PositionBook }) {
  return (
    <section className="rounded-lg border border-slate-800 bg-[#10151e]">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-slate-200">MODEL BOOK</h2>
          <p className="text-[11px] text-slate-500">{book.stance}</p>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">Risk budget</div>
          <div className="font-mono text-lg text-slate-100">
            {book.riskBudget}
            <span className="text-xs text-slate-500">/100</span>
          </div>
        </div>
      </header>

      <ul className="divide-y divide-slate-800/70">
        {book.positions.map((p) => (
          <li key={p.asset} className="px-4 py-3">
            <div className="flex items-center gap-2">
              <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold tracking-wide ${DIR_STYLE[p.direction]}`}>
                {p.direction === "Overweight" ? "OW" : p.direction === "Underweight" ? "UW" : "N"}
              </span>
              <span className="text-[13px] font-medium text-slate-200">{p.asset}</span>
              <span className="font-mono text-[10px] text-slate-500">{p.proxy}</span>
              <span className="ml-auto font-mono text-[11px] text-sky-400" title={`Conviction ${p.conviction}/5`}>
                {"●".repeat(p.conviction)}
                <span className="text-slate-700">{"●".repeat(5 - p.conviction)}</span>
              </span>
            </div>
            <ul className="mt-1.5 space-y-1 pl-1">
              {p.thesis.map((t, i) => (
                <li key={i} className={`text-[11px] leading-relaxed ${t.startsWith("⚠") ? "text-amber-300" : "text-slate-400"}`}>
                  {t}
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-[11px] leading-relaxed text-rose-300/80">
              <span className="font-semibold text-rose-400/90">Flips when: </span>
              {p.invalidation}
            </p>
          </li>
        ))}
      </ul>

      {book.notes.length > 0 && (
        <div className="border-t border-slate-800 px-4 py-3">
          <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Desk notes
          </h3>
          <ul className="space-y-1.5">
            {book.notes.map((n, i) => (
              <li key={i} className="text-[11px] leading-relaxed text-slate-400">
                <span className="text-sky-500">▸ </span>
                {n}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="border-t border-slate-800 px-4 py-2.5 text-[10px] leading-relaxed text-slate-600">
        {book.disclaimer}
      </p>
    </section>
  );
}
