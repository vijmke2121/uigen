"use client";

import type { SeriesPoint, YieldCurvePoint } from "@/lib/macro/types";

export function Sparkline({
  points,
  width = 150,
  height = 36,
  positiveIsGood = true,
}: {
  points: SeriesPoint[];
  width?: number;
  height?: number;
  positiveIsGood?: boolean;
}) {
  if (points.length < 2) return <div style={{ width, height }} />;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const pad = 2;
  const step = (width - pad * 2) / (values.length - 1);
  const y = (v: number) => pad + (1 - (v - min) / range) * (height - pad * 2);

  const path = values
    .map((v, i) => `${i === 0 ? "M" : "L"}${(pad + i * step).toFixed(1)},${y(v).toFixed(1)}`)
    .join(" ");

  const rising = values[values.length - 1] >= values[0];
  const good = positiveIsGood ? rising : !rising;
  const stroke = good ? "#34d399" : "#fb7185";

  return (
    <svg width={width} height={height} className="block shrink-0" aria-hidden>
      <path d={path} fill="none" stroke={stroke} strokeWidth={1.5} />
      <circle
        cx={pad + (values.length - 1) * step}
        cy={y(values[values.length - 1])}
        r={2}
        fill={stroke}
      />
    </svg>
  );
}

export function YieldCurveChart({ curve }: { curve: YieldCurvePoint[] }) {
  if (curve.length < 2) return null;
  const width = 260;
  const height = 110;
  const padL = 30;
  const padR = 14;
  const padT = 10;
  const padB = 20;

  const yields = curve.map((c) => c.yield);
  const min = Math.floor(Math.min(...yields) * 4) / 4 - 0.25;
  const max = Math.ceil(Math.max(...yields) * 4) / 4 + 0.25;
  // sqrt-scale on maturity spreads the front end out like dealer curve charts
  const xs = curve.map((c) => Math.sqrt(c.years));
  const xMax = Math.max(...xs);
  const x = (i: number) => padL + (xs[i] / xMax) * (width - padL - padR);
  const y = (v: number) => padT + (1 - (v - min) / (max - min)) * (height - padT - padB);

  const path = curve
    .map((c, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(c.yield).toFixed(1)}`)
    .join(" ");

  return (
    <svg width={width} height={height} className="block" aria-label="US Treasury yield curve">
      {[min, (min + max) / 2, max].map((v) => (
        <g key={v}>
          <line x1={padL} x2={width - padR} y1={y(v)} y2={y(v)} stroke="#1e293b" strokeWidth={1} />
          <text x={2} y={y(v) + 3} fill="#64748b" fontSize={9} fontFamily="monospace">
            {v.toFixed(1)}
          </text>
        </g>
      ))}
      <path d={path} fill="none" stroke="#38bdf8" strokeWidth={2} />
      {curve.map((c, i) => (
        <g key={c.tenor}>
          <circle cx={x(i)} cy={y(c.yield)} r={3} fill="#38bdf8" />
          <text
            x={x(i)}
            y={height - 6}
            fill="#94a3b8"
            fontSize={9}
            fontFamily="monospace"
            textAnchor="middle"
          >
            {c.tenor}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** Composite gauge: -100..+100 horizontal bar with needle. */
export function CompositeGauge({ value }: { value: number }) {
  const width = 220;
  const height = 46;
  const barY = 18;
  const barH = 10;
  const xFor = (v: number) => ((v + 100) / 200) * width;
  return (
    <svg width={width} height={height} className="block" aria-label={`Composite score ${value}`}>
      <defs>
        <linearGradient id="riskGrad" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="#e11d48" />
          <stop offset="50%" stopColor="#64748b" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
      </defs>
      <rect x={0} y={barY} width={width} height={barH} rx={5} fill="url(#riskGrad)" opacity={0.85} />
      <line x1={width / 2} x2={width / 2} y1={barY - 3} y2={barY + barH + 3} stroke="#0f172a" strokeWidth={2} />
      <polygon
        points={`${xFor(value) - 5},${barY - 7} ${xFor(value) + 5},${barY - 7} ${xFor(value)},${barY - 1}`}
        fill="#f8fafc"
      />
      <text x={0} y={height - 4} fill="#64748b" fontSize={9} fontFamily="monospace">
        RISK-OFF
      </text>
      <text x={width} y={height - 4} fill="#64748b" fontSize={9} fontFamily="monospace" textAnchor="end">
        RISK-ON
      </text>
    </svg>
  );
}
