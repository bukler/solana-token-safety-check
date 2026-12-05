#!/usr/bin/env bash
# Static build for the free GitHub Pages demo.
# Route Handlers that read the Request cannot be statically exported,
# so src/app/api is moved aside for the build and restored afterwards.
# The API routes (incl. the Blink endpoint) stay in the repo and work
# on any server deployment (e.g. one-click Deploy to Vercel).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -d src/app/api ]; then
  mv src/app/api .api-stash
  trap 'mv .api-stash src/app/api' EXIT
fi

STATIC_EXPORT=1 NEXT_PUBLIC_SITE_URL=https://bukler.github.io/solana-token-safety-check npm run build

# GitHub Pages serves Jekyll by default; .nojekyll disables it so
# files/folders starting with _ are served correctly.
touch out/.nojekyll
echo "Static build done: ./out"
