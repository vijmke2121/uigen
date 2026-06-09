"use client";

import type { TorqueList as TorqueListData } from "@/lib/macro/types";

function TorqueBars({ n }: { n: number }) {
  return (
    <span className="font-mono text-[10px] tracking-tighter" title={`Torque ${n}/5`}>
      <span className="text-orange-400">{"▮".repeat(n)}</span>
      <span className="text-slate-700">{"▮".repeat(5 - n)}</span>
    </span>
  );
}

export function TorqueList({ data }: { data: TorqueListData }) {
  return (
    <section className="rounded-lg border border-orange-500/25 bg-[#10151e]">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-800 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-slate-100">
            <span className="text-orange-400">{"⚡ TODAY'S BUYS"}</span> — MAX TORQUE LIST
          </h2>
          <p className="text-[11px] text-slate-500">
            Ranked by regime fit × beta, re-scored on every data refresh and wire tick. Long-only; hedges live in the model book.
          </p>
        </div>
        <span className="font-mono text-[10px] text-slate-500">{data.ideas.length} names</span>
      </header>

      {data.trimmedBy && (
        <p className="border-b border-amber-500/20 bg-amber-500/5 px-4 py-2 text-[11px] text-amber-300">
          ⚠ List trimmed: {data.trimmedBy}.
        </p>
      )}

      <ol className="grid grid-cols-1 gap-px bg-slate-800 sm:grid-cols-2 xl:grid-cols-5">
        {data.ideas.map((idea) => (
          <li key={idea.ticker} className="bg-[#10151e] p-3">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[10px] text-slate-600">#{idea.rank}</span>
              <span className="font-mono text-base font-bold text-slate-100">{idea.ticker}</span>
              <TorqueBars n={idea.torque} />
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className="text-[11px] text-slate-400">{idea.name}</span>
              <span className="rounded border border-slate-700 px-1 py-px text-[8px] font-mono text-slate-500">
                {idea.vehicle}
              </span>
            </div>
            <p className="mt-1.5 text-[10.5px] leading-snug text-slate-400">{idea.why}</p>
            {idea.leveredAlt && (
              <p className="mt-1 text-[10px] text-orange-300/80">
                Turbo: <span className="font-mono">{idea.leveredAlt}</span> — decay risk, intraday-to-weeks only
              </p>
            )}
            <p className="mt-1 text-[10px] leading-snug text-rose-300/70">
              Out if: {idea.invalidation}
            </p>
          </li>
        ))}
      </ol>

      <p className="border-t border-slate-800 px-4 py-2 text-[10px] text-slate-600">
        Model output, not investment advice. Torque cuts both ways — these are the names that move most against you when the regime call is wrong.
      </p>
    </section>
  );
}
