# Solana 代币买前安检 · Token Safety Check

**买任何 Solana 代币之前，先贴地址查一次安检，出红绿灯报告。**

Built for the **Superteam × CoinGecko × Solana Long Tail Hackathon** — **Consumer Apps** track only.
This project was started on 2026-12-05 (after 2026-12-01) and is submitted to one track only.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fbukler%2Fsolana-token-safety-check)

- **Live demo (GitHub Pages, static):** https://bukler.github.io/solana-token-safety-check/
- **Full version (Vercel, includes the Blink endpoint):** deploy with the button above.

![Home](docs/screenshots/01-home.png)

## What it does

1. **One-click safety check** — paste a Solana token (mint) address, get a report in under 30 seconds: liquidity, pool age, mint/freeze authority, holder concentration, recent large sells.
2. **Traffic-light verdict** — PASS / CAUTION / DANGER, with the exact number behind every conclusion. No black-box score.
3. **Wallet mode** — connect a wallet (Solana Wallet Adapter, Phantom supported) and see the tokens you already hold with value and 24h change. There is no cost-basis data, so P&L is shown as **24h value change**, never an invented cost price. Read-only: no transaction is ever initiated.
4. **Share card** — one click renders a designed report card (client-side canvas) and downloads it as a PNG for X / Douyin.
5. **Solana Blink** — the same check as an Action: paste an address in an X post and check it without leaving the feed. `GET /api/actions/check?address=…` returns the metadata; `POST` runs the check and returns a **0-SOL memo transaction** (no funds move; the user only pays the ~0.000005 SOL network fee) plus the verdict in the `message` field and a completed-action summary in `links.next`.

![SOL report](docs/screenshots/02-report-sol.png)

![Wallet mode](docs/screenshots/03-wallet.png)

## Scoring (transparent)

Start at 100. Each DANGER item −25, each CAUTION item −10, floor 0. Any DANGER → verdict DANGER; no DANGER but any CAUTION → CAUTION; otherwise PASS. Items whose data is temporarily unavailable are shown as **UNKNOWN** and cost nothing, instead of being silently dropped.

| Check | PASS | CAUTION | DANGER |
|---|---|---|---|
| Liquidity (most-traded pool) | ≥ $100K | $10K–$100K | < $10K |
| Pool age | ≥ 90 days | 7–90 days | < 7 days |
| Mint authority | renounced | — | not renounced (unknown token) |
| Mint authority, established token* | renounced | not renounced | — |
| Freeze authority | renounced | not renounced | — |
| Top-10 holder share | < 20% | 20–40% | > 40% |
| Large sells, 24h (single sell ≥ max($10K, 1% of pool 24h volume)) | 0 | 1–2 | ≥ 3 |

\* A token counts as established when CoinGecko lists it (`coingecko_coin_id` present) with ≥ $1M liquidity and a pool ≥ 90 days old — e.g. USDC, whose issuer holding mint authority is normal by design (Circle mints/burns USDC). It is still flagged as CAUTION because the holding depends on trusting the issuer.

This tool only flags risk. It is not investment advice.

## How CoinGecko API is used

CoinGecko data is the core of the product: every price, pool, liquidity, volume and trade figure in a report comes from CoinGecko's Onchain API (`api.coingecko.com/api/v3/onchain`):

- `GET /onchain/networks/solana/tokens/{address}` — token name, symbol, decimals, price, FDV, market cap.
- `GET /onchain/networks/solana/tokens/{address}/pools` — pools for liquidity, pool age, 24h volume and 24h price change (most-traded pool is the representative pool).
- `GET /onchain/networks/solana/pools/{pool}/trades` — recent trades for the large-sell check.

**API key status (please read):** as of 2026-12-05 the CoinGecko Onchain endpoints answer `401 "Requests without API key are not allowed for this endpoint"` without a key (verified 2026-12-05; the token endpoint still answered keyless earlier the same day, then also started returning 401). So the app has two modes:

- **With `COINGECKO_API_KEY` set** (server proxy `/api/check` and the Blink endpoint): all calls go to the Pro endpoints (`pro-api.coingecko.com`). This is the intended production path once the free Analyst API key is added to the deploy environment.
- **Without a key:** the same calls fall back to **GeckoTerminal** (`api.geckoterminal.com/api/v2`), CoinGecko's own DEX-data product, which serves the identical JSON:API shape without a key. The report footer shows which provider served each section, so the fallback is never hidden.

Client calls are cached for 60 seconds to stay inside the public rate limits.

## How Solana is used

- **Public RPC** (`https://api.mainnet-beta.solana.com`, override with `NEXT_PUBLIC_SOLANA_RPC_URL`): `getParsedAccountInfo` reads the mint/freeze authority and supply; `getTokenLargestAccounts` + `getTokenSupply` compute the Top-10 holder share. The public RPC rate-limits `getTokenLargestAccounts` (429); the app retries once and otherwise reports the check as UNKNOWN instead of guessing.
- **Wallet** (`@solana/wallet-adapter-react`, Phantom supported): read-only `getParsedTokenAccountsByOwner` lists SPL holdings; prices come from CoinGecko. No transaction is ever built or sent from wallet mode.
- **Blink / Action** (`@solana/actions`): `app/api/actions/check/route.ts` implements the Actions spec (GET metadata, POST returns a transaction). Because the spec requires POST to return a signable transaction — a message-only response is not supported — POST returns a transaction containing a single Memo instruction (`Token safety check <addr>: <verdict>`) that moves **0 SOL**. The verdict travels in the `message` field and in a `links.next` completed action. Discovery file: `public/.well-known/actions.json`.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:3000
```

Optional: copy `.env.example` to `.env.local` and set `COINGECKO_API_KEY` (see below).

```bash
npm run build      # full build (server + API routes + Blink)
npm start          # production server
npm run build:static  # static export for GitHub Pages (see "Deploy")
npm run lint
```

## Deploy

### Option A — Vercel (full version, recommended)

Click **Deploy with Vercel** at the top, or:

```bash
vercel
```

Set `COINGECKO_API_KEY` in the Vercel dashboard (Environment Variables) to use the CoinGecko Pro endpoints. No other variables are required.

### Option B — GitHub Pages (static demo, free)

The static export (`npm run build:static` → `out/`) is published to the **`gh-pages` branch**, which GitHub Pages serves at https://bukler.github.io/solana-token-safety-check/. The static build temporarily moves `src/app/api` aside (Next.js static export cannot export request-dependent Route Handlers) and restores it afterwards; the API routes stay in the repo and work on any server deployment. The static site calls CoinGecko/GeckoTerminal directly from the browser (CORS allows it) and falls back the same way.

> Note: the repo also ships `.github/workflows/deploy-pages.yml` (Actions-based deploy) in the local working copy, but it could not be pushed: the stored GitHub token has only the `repo` scope, and GitHub refuses `.github/workflows/*` files without the `workflow` scope. Until the token is re-authorized with that scope, Pages deploys from the `gh-pages` branch as described above.

> The Pages demo has no server, so the Blink endpoint is **not live** on the Pages URL. The Blink code is in the repo (`app/api/actions/check/route.ts`) and goes live with any Vercel deploy; the demo video shows it running against a local server. This is stated here deliberately — the Pages link is the web demo, not the Blink host.

## Environment variables

See `.env.example` (names and comments only — never put a real key in the repo):

| Variable | Required | Purpose |
|---|---|---|
| `COINGECKO_API_KEY` | No | CoinGecko Analyst/Pro key. With it, the server proxy and Blink use Pro endpoints; without it they use the public endpoints + GeckoTerminal fallback. |
| `NEXT_PUBLIC_SITE_URL` | No | Public site URL (Blink icon + links). Defaults to the GitHub Pages URL. |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | No | Solana RPC endpoint. Defaults to `https://api.mainnet-beta.solana.com`. |

**How to get the key:** the free CoinGecko Analyst API key (500K calls/month) is claimed from CoinGecko before 2026-12-12 and added to the deploy environment (`.env.local` locally, Vercel dashboard in production). No email registration or account creation is done by this repo.

## Project structure

```
src/
  app/
    page.tsx                 # check UI + report + scoring rules
    layout.tsx               # metadata + wallet provider
    api/check/route.ts       # server proxy (CoinGecko key when set)
    api/actions/check/route.ts  # Blink Action (GET metadata / POST check)
  lib/
    check.ts                 # safety-check logic + scoring (shared)
    coingecko.ts             # CoinGecko Onchain client (+ GeckoTerminal fallback)
    solana.ts                # Solana RPC helpers
    shareCard.ts             # canvas report-card renderer
  components/
    WalletMode.tsx           # wallet holdings view
    WalletProvider.tsx       # Solana wallet adapter setup
public/.well-known/actions.json  # Blink discovery file
scripts/build-static.sh      # static export for GitHub Pages
.github/workflows/deploy-pages.yml
docs/screenshots/           # real UI screenshots
```

## Attribution

Data by [CoinGecko](https://www.coingecko.com/). Pool/trade data without an API key is served by [GeckoTerminal](https://www.geckoterminal.com/) (CoinGecko's DEX data product) as documented above. Price and market data: CoinGecko. This project is not affiliated with or endorsed by CoinGecko, Solana, or Superteam.

## License

MIT — see [LICENSE](LICENSE).
