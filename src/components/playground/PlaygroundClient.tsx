"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { FileSystemProvider } from "@/lib/contexts/file-system-context";
import { useFileSystem } from "@/lib/contexts/file-system-context";
import { VirtualFileSystem } from "@/lib/file-system";
import {
  createImportMap,
  createPreviewHTML,
} from "@/lib/transform/jsx-transformer";
import { generationPrompt } from "@/lib/prompts/generation";
import { Sparkles, Zap, RotateCcw, Code2, Eye, ChevronRight } from "lucide-react";

const EXAMPLES = [
  { label: "Bouncing balls", prompt: "Create a physics simulation with 15 colorful bouncing balls that collide with each other and the walls using requestAnimationFrame" },
  { label: "Solar system", prompt: "Build an animated solar system with the sun and 8 planets orbiting at correct relative speeds, with glowing effects" },
  { label: "Matrix rain", prompt: "Create the Matrix digital rain effect with falling green katakana characters" },
  { label: "Audio visualizer", prompt: "Build a beautiful audio visualizer that reacts to microphone input with colorful frequency bars" },
  { label: "3D cube", prompt: "Render a wireframe 3D rotating cube using only canvas 2D transforms — no WebGL" },
  { label: "Particle system", prompt: "Create an interactive particle system where particles are attracted to the mouse cursor with trails" },
  { label: "Mandelbrot", prompt: "Render the Mandelbrot fractal set on a canvas with colorful gradient coloring and zoom on click" },
  { label: "Fluid sim", prompt: "Build a fluid simulation where you can draw viscous colored fluid that spreads and mixes" },
];

// ── Streaming code panel ─────────────────────────────────────────────────────

function StreamingCode({ text, filename }: { text: string; filename: string }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [text]);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2 border-b border-white/5 bg-black/20 shrink-0">
        <Code2 size={13} className="text-purple-400" />
        <span className="text-xs text-slate-400 font-mono">{filename || "generating..."}</span>
        <span className="ml-auto flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
          <span className="text-xs text-green-400">streaming</span>
        </span>
      </div>
      <pre
        ref={ref}
        className="flex-1 overflow-auto p-4 text-xs font-mono leading-relaxed text-slate-300 bg-transparent"
        style={{ scrollBehavior: "smooth" }}
      >
        <code>{text}</code>
        <span className="inline-block w-2 h-4 bg-purple-400 ml-0.5 animate-pulse align-middle" />
      </pre>
    </div>
  );
}

// ── Live preview ─────────────────────────────────────────────────────────────

function LivePreview({ refreshTrigger }: { refreshTrigger: number }) {
  const { getAllFiles } = useFileSystem();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [hasContent, setHasContent] = useState(false);

  useEffect(() => {
    const files = getAllFiles();
    if (files.size === 0) return;

    let entryPoint = "/App.jsx";
    const entries = ["/App.jsx", "/App.tsx", "/index.jsx", "/index.tsx"];
    if (!files.has(entryPoint)) {
      const found = entries.find((p) => files.has(p));
      if (found) entryPoint = found;
    }
    if (!files.has(entryPoint)) return;

    try {
      const { importMap, styles, errors } = createImportMap(files);
      const html = createPreviewHTML(entryPoint, importMap, styles, errors);
      if (iframeRef.current) {
        iframeRef.current.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
        iframeRef.current.srcdoc = html;
        setHasContent(true);
      }
    } catch (e) {
      console.error(e);
    }
  }, [refreshTrigger, getAllFiles]);

  return (
    <div className="relative w-full h-full">
      {!hasContent && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/80 z-10">
          <div className="text-5xl animate-bounce">⚡</div>
          <p className="text-slate-400 text-sm">Preview appears as code streams in</p>
        </div>
      )}
      <iframe ref={iframeRef} className="w-full h-full border-0 bg-white" title="Live Preview" />
    </div>
  );
}

// ── Inner playground (needs FileSystem context) ───────────────────────────────

function PlaygroundInner() {
  const { handleToolCall, reset, refreshTrigger, getAllFiles } = useFileSystem();
  const [prompt, setPrompt] = useState("");
  const [startTime, setStartTime] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [activeView, setActiveView] = useState<"preview" | "code">("preview");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { messages, status, append } = useChat({
    api: "/api/chat",
    body: useMemo(() => ({ files: {} }), []),
    onToolCall: ({ toolCall }) => {
      handleToolCall(toolCall);
    },
  });

  // Elapsed timer
  useEffect(() => {
    if (status === "streaming" || status === "submitted") {
      if (!startTime) setStartTime(Date.now());
      const id = setInterval(() => setElapsed(Date.now() - (startTime ?? Date.now())), 100);
      return () => clearInterval(id);
    } else {
      if (status === "ready" && startTime) setStartTime(null);
    }
  }, [status, startTime]);

  const isGenerating = status === "streaming" || status === "submitted";
  const fileCount = getAllFiles().size;

  // Extract streaming code from partial tool calls
  const streamingInfo = useMemo(() => {
    if (!isGenerating) return null;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant") return null;
    const invocations = (last as any).toolInvocations ?? [];
    // Find the latest partial-call or call for str_replace_editor
    for (let i = invocations.length - 1; i >= 0; i--) {
      const inv = invocations[i];
      if (inv.toolName === "str_replace_editor") {
        const args = inv.args ?? {};
        if (args.command === "create" && args.file_text) {
          return { filename: args.path ?? "", text: args.file_text };
        }
        if (args.command === "str_replace" && args.new_str) {
          return { filename: args.path ?? "", text: args.new_str };
        }
      }
    }
    return null;
  }, [messages, isGenerating]);

  const handleGenerate = useCallback(async () => {
    if (!prompt.trim() || isGenerating) return;
    reset();
    setElapsed(0);
    setStartTime(Date.now());
    const p = prompt.trim();
    setPrompt("");
    await append(
      { role: "user", content: p },
      {
        body: {
          files: {},
          systemPrompt: generationPrompt,
        },
      }
    );
  }, [prompt, isGenerating, reset, append]);

  const handleExample = useCallback((ex: typeof EXAMPLES[0]) => {
    setPrompt(ex.prompt);
    textareaRef.current?.focus();
  }, []);

  const handleKey = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        handleGenerate();
      }
    },
    [handleGenerate]
  );

  return (
    <div className="flex flex-col h-screen bg-slate-950 text-white overflow-hidden">
      {/* Aurora background */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div
          className="absolute -top-40 -left-40 w-[600px] h-[600px] rounded-full opacity-20"
          style={{ background: "radial-gradient(circle, #7c3aed 0%, transparent 70%)", filter: "blur(80px)" }}
        />
        <div
          className="absolute -bottom-40 -right-40 w-[500px] h-[500px] rounded-full opacity-15"
          style={{ background: "radial-gradient(circle, #2563eb 0%, transparent 70%)", filter: "blur(80px)" }}
        />
      </div>

      {/* Header */}
      <header className="relative z-10 flex items-center gap-3 px-6 py-3 border-b border-white/5 bg-slate-900/60 backdrop-blur-sm shrink-0">
        <div className="flex items-center gap-2">
          <Zap size={18} className="text-yellow-400" />
          <span className="font-bold text-sm tracking-wide">AI Playground</span>
        </div>
        <div className="ml-4 flex items-center gap-1">
          {["preview", "code"].map((v) => (
            <button
              key={v}
              onClick={() => setActiveView(v as any)}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                activeView === v
                  ? "bg-white/10 text-white"
                  : "text-slate-500 hover:text-slate-300"
              }`}
            >
              {v === "preview" ? <Eye size={12} /> : <Code2 size={12} />}
              {v.charAt(0).toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-4 text-xs text-slate-500">
          {fileCount > 0 && (
            <span>{fileCount} file{fileCount !== 1 ? "s" : ""}</span>
          )}
          {isGenerating && (
            <span className="text-purple-400 font-mono">{(elapsed / 1000).toFixed(1)}s</span>
          )}
          {fileCount > 0 && !isGenerating && (
            <button
              onClick={() => { reset(); setElapsed(0); }}
              className="flex items-center gap-1 hover:text-slate-300 transition-colors"
            >
              <RotateCcw size={12} />
              Reset
            </button>
          )}
        </div>
      </header>

      {/* Main area */}
      <div className="relative z-10 flex flex-1 overflow-hidden">
        {/* Left: prompt panel */}
        <div className="flex flex-col w-[340px] shrink-0 border-r border-white/5 bg-slate-900/40 backdrop-blur-sm">
          {/* Example chips */}
          <div className="p-4 border-b border-white/5">
            <p className="text-xs text-slate-500 mb-3 font-medium uppercase tracking-wider">Try an example</p>
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex.label}
                  onClick={() => handleExample(ex)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/5 hover:border-white/10 transition-all"
                >
                  <ChevronRight size={10} className="text-purple-400" />
                  {ex.label}
                </button>
              ))}
            </div>
          </div>

          {/* Prompt input */}
          <div className="flex flex-col flex-1 p-4 gap-3">
            <p className="text-xs text-slate-500 font-medium uppercase tracking-wider">Your prompt</p>
            <textarea
              ref={textareaRef}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={handleKey}
              disabled={isGenerating}
              placeholder="Describe what you want to build..."
              className="flex-1 resize-none bg-white/5 border border-white/10 rounded-xl p-3 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-purple-500/50 focus:bg-white/8 transition-all disabled:opacity-50"
            />
            <button
              onClick={handleGenerate}
              disabled={!prompt.trim() || isGenerating}
              className="flex items-center justify-center gap-2 w-full py-3 rounded-xl font-semibold text-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                background: isGenerating
                  ? "rgba(124,58,237,0.3)"
                  : "linear-gradient(135deg, #7c3aed 0%, #2563eb 100%)",
                boxShadow: isGenerating ? "none" : "0 0 30px rgba(124,58,237,0.4)",
              }}
            >
              {isGenerating ? (
                <>
                  <span className="w-4 h-4 border-2 border-purple-300 border-t-transparent rounded-full animate-spin" />
                  Generating…
                </>
              ) : (
                <>
                  <Sparkles size={15} />
                  Generate  <span className="text-xs opacity-60 ml-1">⌘↵</span>
                </>
              )}
            </button>
          </div>

          {/* Activity log */}
          <div className="border-t border-white/5 p-4 max-h-48 overflow-y-auto">
            <p className="text-xs text-slate-600 mb-2 font-medium uppercase tracking-wider">Activity</p>
            <div className="space-y-1">
              {messages
                .filter((m) => m.role === "assistant")
                .flatMap((m: any) => m.toolInvocations ?? [])
                .filter((inv: any) => inv.toolName === "str_replace_editor")
                .slice(-8)
                .map((inv: any, i: number) => (
                  <div key={i} className="flex items-center gap-2 text-xs text-slate-500 font-mono">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${inv.state === "result" ? "bg-green-400" : "bg-yellow-400 animate-pulse"}`} />
                    <span className="truncate">{inv.args?.command} {inv.args?.path}</span>
                  </div>
                ))}
              {isGenerating && (
                <div className="flex items-center gap-2 text-xs text-purple-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-pulse shrink-0" />
                  Claude is thinking…
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: preview + code */}
        <div className="flex flex-col flex-1 overflow-hidden">
          {activeView === "preview" ? (
            <div className="flex flex-col flex-1 overflow-hidden">
              {/* Preview takes most space */}
              <div className={`${streamingInfo ? "flex-1" : "flex-1"} overflow-hidden`}>
                <LivePreview refreshTrigger={refreshTrigger} />
              </div>
              {/* Streaming code strip at bottom when generating */}
              {streamingInfo && (
                <div
                  className="h-56 shrink-0 border-t border-white/5 overflow-hidden"
                  style={{ background: "rgba(0,0,0,0.5)" }}
                >
                  <StreamingCode text={streamingInfo.text} filename={streamingInfo.filename} />
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 overflow-hidden" style={{ background: "rgba(0,0,0,0.4)" }}>
              {streamingInfo ? (
                <StreamingCode text={streamingInfo.text} filename={streamingInfo.filename} />
              ) : (
                <div className="flex flex-col items-center justify-center h-full gap-3 text-slate-600">
                  <Code2 size={32} />
                  <p className="text-sm">Code will appear here while generating</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Root export ───────────────────────────────────────────────────────────────

const _fs = new VirtualFileSystem();

export function PlaygroundClient() {
  return (
    <FileSystemProvider fileSystem={_fs}>
      <PlaygroundInner />
    </FileSystemProvider>
  );
}
