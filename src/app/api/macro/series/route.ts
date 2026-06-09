import { NextResponse } from "next/server";
import { buildSnapshot, type SeriesBundle } from "@/lib/macro/indicators";
import {
  cached,
  fetchFredSeries,
  fetchYahooDaily,
  pool,
  FRED_IDS,
} from "@/lib/macro/sources";
import { simulateSeries } from "@/lib/macro/sim";
import type { RawSeries } from "@/lib/macro/types";

export const dynamic = "force-dynamic";
// Cold start fetches ~20 FRED series; give serverless hosts headroom beyond
// their default 10s function timeout.
export const maxDuration = 60;

const SNAPSHOT_TTL_MS = 10 * 60 * 1000;

async function loadBundle(): Promise<SeriesBundle> {
  const now = new Date();
  const bundle: SeriesBundle = {};

  const fredJobs = FRED_IDS.map((id) => async (): Promise<RawSeries> => {
    try {
      return await cached(`fred:${id}`, SNAPSHOT_TTL_MS, () => fetchFredSeries(id));
    } catch {
      return simulateSeries(id, now);
    }
  });

  const commodityJobs = [
    cached(`yahoo:HG=F`, SNAPSHOT_TTL_MS, () => fetchYahooDaily("HG=F", "COPPER")).catch(() =>
      simulateSeries("COPPER", now)
    ),
    cached(`yahoo:GC=F`, SNAPSHOT_TTL_MS, () => fetchYahooDaily("GC=F", "GOLD")).catch(() =>
      simulateSeries("GOLD", now)
    ),
  ];

  // FRED throttles bursts: 4-wide pool keeps every series on the live path.
  const [fred, commodities] = await Promise.all([
    pool(fredJobs, 4),
    Promise.all(commodityJobs),
  ]);
  for (const s of [...fred, ...commodities]) bundle[s.id] = s;
  return bundle;
}

export async function GET() {
  try {
    const snapshot = await cached("macro:snapshot", SNAPSHOT_TTL_MS, async () => {
      const bundle = await loadBundle();
      return buildSnapshot(bundle, new Date().toISOString());
    });
    return NextResponse.json(snapshot);
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to build macro snapshot", detail: String(err) },
      { status: 500 }
    );
  }
}
