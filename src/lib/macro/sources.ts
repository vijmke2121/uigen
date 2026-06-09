// Server-side data acquisition. All sources are free and keyless:
// - FRED's public fredgraph.csv endpoint (no API key required). One series
//   per request, fetched through a small concurrency pool — FRED throttles
//   bursts of parallel requests, and the multi-id form returns a ZIP.
// - Yahoo Finance chart API for daily copper/gold futures (FRED lacks daily
//   copper; Stooq sits behind a JS challenge).
// - RSS wires: Federal Reserve press releases, CNBC, MarketWatch
// Every fetch is guarded; callers fall back to the simulator per-series.

import type { RawSeries, SeriesPoint } from "./types";

const FETCH_TIMEOUT_MS = 6000;
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

// ---------------- tiny in-memory cache (per dev-server process) ----------------

interface CacheEntry {
  at: number;
  data: unknown;
}
const cache = new Map<string, CacheEntry>();

export async function cached<T>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < ttlMs) return hit.data as T;
  try {
    const data = await loader();
    cache.set(key, { at: now, data });
    return data;
  } catch (err) {
    // Stale-on-error: a stale answer beats a dead panel.
    if (hit) return hit.data as T;
    throw err;
  }
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, Accept: "text/csv, application/rss+xml, text/xml, */*" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.text();
}

// ---------------- FRED ----------------

export const FRED_IDS = [
  "WALCL",
  "WTREGEN",
  "RRPONTSYD",
  "BAMLH0A0HYM2",
  "BAMLC0A0CM",
  "T10Y2Y",
  "T10Y3M",
  "DGS3MO",
  "DGS2",
  "DGS5",
  "DGS10",
  "DGS30",
  "T10YIE",
  "DFII10",
  "VIXCLS",
  "NFCI",
  "DTWEXBGS",
  "DCOILWTICO",
  "DHHNGSP",
  "SP500",
] as const;

export function parseFredCsv(csv: string, id: string): SeriesPoint[] {
  const lines = csv.trim().split(/\r?\n/);
  const points: SeriesPoint[] = [];
  for (let i = 1; i < lines.length; i++) {
    const comma = lines[i].indexOf(",");
    if (comma < 0) continue;
    const date = lines[i].slice(0, comma).trim();
    const raw = lines[i].slice(comma + 1).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const value = Number(raw);
    if (raw === "." || raw === "" || !isFinite(value)) continue;
    points.push({ date, value });
  }
  if (!points.length) throw new Error(`FRED ${id}: empty series`);
  return points;
}

export async function fetchFredSeries(id: string): Promise<RawSeries> {
  const start = new Date(Date.now() - 3 * 365 * 86400000).toISOString().slice(0, 10);
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${start}`;
  // No retry here: when FRED throttles, retries double the pressure and the
  // worst-case latency. Per-series caching (stale-on-error) plus the sim
  // fallback make a single miss cheap.
  const csv = await fetchText(url);
  return { id, points: parseFredCsv(csv, id), source: "live" };
}

/** Run async jobs with bounded concurrency (FRED throttles request bursts). */
export async function pool<T>(jobs: (() => Promise<T>)[], concurrency: number): Promise<T[]> {
  const results: T[] = new Array(jobs.length);
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const idx = next++;
      results[idx] = await jobs[idx]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  return results;
}

// ---------------- Yahoo Finance (daily copper & gold futures) ----------------

interface YahooChart {
  chart?: {
    result?: {
      timestamp?: number[];
      indicators?: { quote?: { close?: (number | null)[] }[] };
    }[];
  };
}

export function parseYahooChart(json: YahooChart): SeriesPoint[] {
  const result = json.chart?.result?.[0];
  const timestamps = result?.timestamp ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const points: SeriesPoint[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const close = closes[i];
    if (close === null || close === undefined || !isFinite(close)) continue;
    points.push({
      date: new Date(timestamps[i] * 1000).toISOString().slice(0, 10),
      value: close,
    });
  }
  if (!points.length) throw new Error("yahoo: empty series");
  return points;
}

export async function fetchYahooDaily(symbol: string, asId: string): Promise<RawSeries> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?range=2y&interval=1d`;
  const text = await fetchText(url);
  return { id: asId, points: parseYahooChart(JSON.parse(text)), source: "live" };
}

// ---------------- RSS ----------------

export interface RawHeadline {
  title: string;
  url?: string;
  source: string;
  publishedAt: string; // ISO
}

const RSS_FEEDS: { url: string; source: string }[] = [
  { url: "https://www.federalreserve.gov/feeds/press_all.xml", source: "Federal Reserve" },
  { url: "https://www.cnbc.com/id/20910258/device/rss/rss.html", source: "CNBC Markets" },
  { url: "https://www.cnbc.com/id/100003114/device/rss/rss.html", source: "CNBC Top News" },
  { url: "https://feeds.content.dowjones.io/public/rss/mw_topstories", source: "MarketWatch" },
  { url: "https://feeds.content.dowjones.io/public/rss/mw_realtimeheadlines", source: "MarketWatch RT" },
];

function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .trim();
}

/** Minimal RSS <item> extractor — avoids pulling in an XML dependency. */
export function parseRssItems(xml: string, source: string): RawHeadline[] {
  const items: RawHeadline[] = [];
  const itemBlocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  for (const block of itemBlocks) {
    const title = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    if (!title) continue;
    const link = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1];
    const pub =
      block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ??
      block.match(/<dc:date[^>]*>([\s\S]*?)<\/dc:date>/i)?.[1];
    const ts = pub ? Date.parse(decodeEntities(pub)) : NaN;
    items.push({
      title: decodeEntities(title),
      url: link ? decodeEntities(link) : undefined,
      source,
      publishedAt: isFinite(ts) ? new Date(ts).toISOString() : new Date().toISOString(),
    });
  }
  return items;
}

export async function fetchAllHeadlines(): Promise<RawHeadline[]> {
  const results = await Promise.allSettled(
    RSS_FEEDS.map(async (feed) => parseRssItems(await fetchText(feed.url), feed.source))
  );
  const all: RawHeadline[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") all.push(...r.value);
  }
  // Dedupe by normalized title, newest first, cap the wire length.
  const seen = new Set<string>();
  const deduped: RawHeadline[] = [];
  for (const h of all.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))) {
    const key = h.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(h);
    if (deduped.length >= 60) break;
  }
  return deduped;
}
