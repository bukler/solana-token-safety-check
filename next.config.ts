import type { NextConfig } from "next";

// Static export is only for the free GitHub Pages demo. Per the Next.js
// docs bundled with this version, `cacheComponents` and
// `partialPrefetching` are NOT supported with static exports, and Route
// Handlers that read the Request cannot be exported — so the static
// build (scripts/build-static.sh) temporarily moves src/app/api aside.
// The full build (`next build`, used by Vercel) keeps the API routes.
const isStaticExport = process.env.STATIC_EXPORT === "1";

const nextConfig: NextConfig = {
  ...(isStaticExport
    ? {
        output: "export",
        // GitHub Pages project site: https://bukler.github.io/solana-token-safety-check/
        basePath: "/solana-token-safety-check",
      }
    : {
        cacheComponents: true,
        partialPrefetching: true,
      }),
};

export default nextConfig;
