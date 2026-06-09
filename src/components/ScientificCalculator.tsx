"use client";

import { useState, useCallback } from "react";

type AngleMode = "DEG" | "RAD";

const BUTTON_GROUPS = [
  // Row 1: mode + memory
  [
    { label: "DEG", type: "mode", wide: false },
    { label: "MC", type: "memory" },
    { label: "MR", type: "memory" },
    { label: "M+", type: "memory" },
    { label: "M-", type: "memory" },
  ],
  // Row 2: scientific functions
  [
    { label: "2nd", type: "shift" },
    { label: "sin", type: "trig" },
    { label: "cos", type: "trig" },
    { label: "tan", type: "trig" },
    { label: "π", type: "constant" },
  ],
  // Row 3: more functions
  [
    { label: "xʸ", type: "op2" },
    { label: "ln", type: "func" },
    { label: "log", type: "func" },
    { label: "√", type: "func" },
    { label: "e", type: "constant" },
  ],
  // Row 4: brackets and clear
  [
    { label: "(", type: "bracket" },
    { label: ")", type: "bracket" },
    { label: "x²", type: "func" },
    { label: "1/x", type: "func" },
    { label: "AC", type: "clear" },
  ],
  // Row 5: digits + ops
  [
    { label: "7", type: "digit" },
    { label: "8", type: "digit" },
    { label: "9", type: "digit" },
    { label: "DEL", type: "del" },
    { label: "÷", type: "op" },
  ],
  [
    { label: "4", type: "digit" },
    { label: "5", type: "digit" },
    { label: "6", type: "digit" },
    { label: "×", type: "op" },
    { label: "n!", type: "func" },
  ],
  [
    { label: "1", type: "digit" },
    { label: "2", type: "digit" },
    { label: "3", type: "digit" },
    { label: "-", type: "op" },
    { label: "%", type: "op" },
  ],
  [
    { label: "0", type: "digit" },
    { label: ".", type: "dot" },
    { label: "+/-", type: "sign" },
    { label: "+", type: "op" },
    { label: "=", type: "equals" },
  ],
];

function factorial(n: number): number {
  if (n < 0 || !Number.isInteger(n)) return NaN;
  if (n === 0 || n === 1) return 1;
  if (n > 170) return Infinity;
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}

function toRad(deg: number) {
  return (deg * Math.PI) / 180;
}

function formatNumber(n: number): string {
  if (!isFinite(n)) return isNaN(n) ? "Error" : n > 0 ? "Infinity" : "-Infinity";
  const s = n.toPrecision(12);
  const parsed = parseFloat(s);
  if (Math.abs(parsed) >= 1e12 || (Math.abs(parsed) < 1e-7 && parsed !== 0)) {
    return parsed.toExponential(6);
  }
  return String(parsed);
}

export default function ScientificCalculator() {
  const [display, setDisplay] = useState("0");
  const [expression, setExpression] = useState("");
  const [memory, setMemory] = useState(0);
  const [angleMode, setAngleMode] = useState<AngleMode>("DEG");
  const [isShift, setIsShift] = useState(false);
  const [justEvaluated, setJustEvaluated] = useState(false);

  const currentValue = parseFloat(display) || 0;

  const applyTrig = useCallback(
    (fn: string, val: number): number => {
      const x = angleMode === "DEG" ? toRad(val) : val;
      switch (fn) {
        case "sin": return isShift ? Math.asin(val) * (angleMode === "DEG" ? 180 / Math.PI : 1) : Math.sin(x);
        case "cos": return isShift ? Math.acos(val) * (angleMode === "DEG" ? 180 / Math.PI : 1) : Math.cos(x);
        case "tan": return isShift ? Math.atan(val) * (angleMode === "DEG" ? 180 / Math.PI : 1) : Math.tan(x);
        default: return NaN;
      }
    },
    [angleMode, isShift]
  );

  const handleButton = useCallback(
    (label: string, type: string) => {
      setDisplay((prev) => {
        const val = parseFloat(prev) || 0;

        if (type === "mode") {
          setAngleMode((m) => (m === "DEG" ? "RAD" : "DEG"));
          return prev;
        }
        if (type === "shift") {
          setIsShift((s) => !s);
          return prev;
        }
        if (type === "clear") {
          setExpression("");
          setJustEvaluated(false);
          return "0";
        }
        if (type === "del") {
          if (prev.length <= 1) return "0";
          return prev.slice(0, -1) || "0";
        }
        if (type === "memory") {
          if (label === "MC") { setMemory(0); return prev; }
          if (label === "MR") { setJustEvaluated(true); return formatNumber(memory); }
          if (label === "M+") { setMemory((m) => m + val); return prev; }
          if (label === "M-") { setMemory((m) => m - val); return prev; }
        }
        if (type === "digit") {
          if (justEvaluated) { setJustEvaluated(false); return label; }
          return prev === "0" ? label : prev + label;
        }
        if (type === "dot") {
          if (justEvaluated) { setJustEvaluated(false); return "0."; }
          return prev.includes(".") ? prev : prev + ".";
        }
        if (type === "sign") {
          return formatNumber(val * -1);
        }
        if (type === "constant") {
          setJustEvaluated(true);
          return label === "π" ? String(Math.PI) : String(Math.E);
        }
        if (type === "trig") {
          const r = applyTrig(label, val);
          setIsShift(false);
          setJustEvaluated(true);
          return formatNumber(r);
        }
        if (type === "func") {
          let r: number;
          if (label === "ln") r = isShift ? Math.exp(val) : Math.log(val);
          else if (label === "log") r = isShift ? Math.pow(10, val) : Math.log10(val);
          else if (label === "√") r = isShift ? val * val : Math.sqrt(val);
          else if (label === "x²") r = val * val;
          else if (label === "1/x") r = 1 / val;
          else if (label === "n!") r = factorial(Math.round(val));
          else r = NaN;
          setIsShift(false);
          setJustEvaluated(true);
          return formatNumber(r);
        }
        if (type === "op" || type === "op2") {
          const opSymbol = label === "×" ? "*" : label === "÷" ? "/" : label === "xʸ" ? "**" : label;
          setExpression(prev + opSymbol);
          setJustEvaluated(false);
          return "0";
        }
        if (type === "bracket") {
          if (justEvaluated) {
            setExpression(label);
            setJustEvaluated(false);
            return "0";
          }
          setExpression((e) => e + (prev === "0" ? "" : prev) + label);
          return "0";
        }
        if (type === "op" && label === "%") {
          setJustEvaluated(true);
          return formatNumber(val / 100);
        }
        if (type === "equals") {
          try {
            const fullExpr = expression + prev;
            // eslint-disable-next-line no-new-func
            const result = new Function(`return (${fullExpr})`)();
            setExpression("");
            setJustEvaluated(true);
            return formatNumber(result);
          } catch {
            setExpression("");
            setJustEvaluated(true);
            return "Error";
          }
        }
        return prev;
      });
    },
    [expression, memory, applyTrig, isShift, justEvaluated]
  );

  const getButtonStyle = (type: string, label: string): string => {
    const base =
      "flex items-center justify-center rounded-xl text-sm font-semibold select-none cursor-pointer transition-all duration-75 active:scale-95 h-12 ";
    if (type === "equals")
      return base + "col-span-1 bg-blue-500 hover:bg-blue-400 text-white shadow-lg shadow-blue-500/30";
    if (type === "clear")
      return base + "bg-red-500/20 hover:bg-red-500/40 text-red-400 border border-red-500/30";
    if (type === "op" || type === "op2")
      return base + "bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/20";
    if (type === "digit" || type === "dot" || type === "sign")
      return base + "bg-slate-700/80 hover:bg-slate-600/80 text-slate-100 border border-slate-600/30";
    if (type === "shift")
      return base + (isShift
        ? "bg-purple-500/40 text-purple-200 border border-purple-400/50"
        : "bg-slate-700/50 hover:bg-slate-600/50 text-purple-400 border border-purple-500/20");
    if (type === "mode")
      return base + "bg-slate-700/50 hover:bg-slate-600/50 text-cyan-400 border border-cyan-500/20";
    if (type === "memory")
      return base + "bg-slate-700/50 hover:bg-slate-600/50 text-green-400 border border-green-500/20";
    if (type === "del")
      return base + "bg-slate-700/50 hover:bg-slate-600/50 text-orange-400 border border-orange-500/20";
    if (type === "trig" || type === "func" || type === "constant" || type === "bracket")
      return base + "bg-slate-700/50 hover:bg-slate-600/50 text-sky-300 border border-sky-500/20";
    return base + "bg-slate-700/50 hover:bg-slate-600/50 text-slate-200 border border-slate-600/30";
  };

  const displayLabel = (label: string, type: string) => {
    if (type === "trig" && isShift) {
      return { sin: "sin⁻¹", cos: "cos⁻¹", tan: "tan⁻¹" }[label] ?? label;
    }
    if (type === "func" && isShift) {
      return { ln: "eˣ", log: "10ˣ", "√": "x²" }[label] ?? label;
    }
    return label;
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
      <div
        className="w-80 rounded-3xl overflow-hidden shadow-2xl"
        style={{
          background: "linear-gradient(145deg, #1e293b 0%, #0f172a 100%)",
          boxShadow: "0 25px 60px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.05)",
        }}
      >
        {/* Title bar */}
        <div className="flex items-center gap-2 px-4 pt-4 pb-2">
          <div className="w-3 h-3 rounded-full bg-red-500/70" />
          <div className="w-3 h-3 rounded-full bg-yellow-500/70" />
          <div className="w-3 h-3 rounded-full bg-green-500/70" />
          <span className="ml-2 text-slate-500 text-xs font-medium tracking-wider">SCIENTIFIC</span>
          <span className="ml-auto text-xs font-medium px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
            {angleMode}
          </span>
          {memory !== 0 && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-green-500/10 text-green-400 border border-green-500/20">
              M
            </span>
          )}
        </div>

        {/* Display */}
        <div className="px-4 pb-3">
          <div
            className="rounded-2xl p-4 text-right"
            style={{ background: "rgba(0,0,0,0.4)", border: "1px solid rgba(255,255,255,0.06)" }}
          >
            <div className="text-slate-500 text-xs h-5 overflow-hidden text-ellipsis whitespace-nowrap">
              {expression || " "}
            </div>
            <div
              className="text-white font-light mt-1 overflow-hidden text-ellipsis whitespace-nowrap"
              style={{ fontSize: display.length > 12 ? "1.4rem" : display.length > 8 ? "1.8rem" : "2.4rem" }}
            >
              {display}
            </div>
          </div>
        </div>

        {/* Buttons */}
        <div className="px-3 pb-4 grid grid-cols-5 gap-2">
          {BUTTON_GROUPS.flat().map((btn, i) => (
            <button
              key={`${btn.label}-${i}`}
              onClick={() => handleButton(btn.label, btn.type)}
              className={getButtonStyle(btn.type, btn.label)}
            >
              {displayLabel(btn.label, btn.type)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
