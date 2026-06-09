// Load the Node 25+ Web Storage shim first. Next loads this config before
// any app code, so importing here is early enough — and unlike the previous
// NODE_OPTIONS='--require …' approach, this works on Windows.
import "./node-compat.cjs";

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Set MACRO_ONLY=1 on a shared deployment (e.g. Vercel) to land visitors on
  // the macro dashboard instead of the uigen app, whose auth/DB features
  // aren't available on serverless SQLite.
  async redirects() {
    if (!process.env.MACRO_ONLY) return [];
    return [{ source: "/", destination: "/macro", permanent: false }];
  },
};

export default nextConfig;
