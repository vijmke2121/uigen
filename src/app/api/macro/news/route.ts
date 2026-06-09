import { NextResponse } from "next/server";
import {
  computeNewsPulse,
  interpretHeadline,
  pulseCompositeAdjustment,
} from "@/lib/macro/news-interpreter";
import { cached, fetchAllHeadlines, type RawHeadline } from "@/lib/macro/sources";
import { simulateNews } from "@/lib/macro/sim";
import type { NewsItem } from "@/lib/macro/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NEWS_TTL_MS = 60 * 1000;

function toItems(headlines: RawHeadline[], simulated: boolean): NewsItem[] {
  return headlines.map((h, i) => ({
    id: `${simulated ? "sim" : "live"}-${Date.parse(h.publishedAt)}-${i}`,
    title: h.title,
    source: h.source,
    url: h.url,
    publishedAt: h.publishedAt,
    simulated,
    interpretation: interpretHeadline(h.title),
  }));
}

export async function GET() {
  try {
    const items = await cached("macro:news", NEWS_TTL_MS, async () => {
      const live = await fetchAllHeadlines().catch(() => []);
      if (live.length > 0) return toItems(live, false);
      return toItems(simulateNews(), true);
    });
    const pulse = computeNewsPulse(items, Date.now());
    return NextResponse.json({
      asOf: new Date().toISOString(),
      items,
      pulse,
      pulseAdjustment: pulseCompositeAdjustment(pulse),
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to load news wire", detail: String(err) },
      { status: 500 }
    );
  }
}
