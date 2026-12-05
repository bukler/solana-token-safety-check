// CoinGecko Onchain API client (api.coingecko.com/api/v3/onchain).
// Works in the browser against the public endpoints (no key) and on the
// server with an optional COINGECKO_API_KEY (Pro endpoints).
// Docs: https://docs.coingecko.com/reference/onchain

export const CG_PUBLIC_BASE = "https://api.coingecko.com/api/v3/onchain";
export const CG_PRO_BASE = "https://pro-api.coingecko.com/api/v3/onchain";
// GeckoTerminal is CoinGecko's own DEX-data product and its public API
// has the same JSON:API shape as the CoinGecko Onchain API.
// Fallback for pools/trades only: as of 2026-12-05 the CoinGecko
// Onchain pools/trades endpoints answer 401 without an API key, while
// the token endpoint still works keyless. When COINGECKO_API_KEY is set
// (Pro), CoinGecko serves everything and this fallback is never used.
export const GT_PUBLIC_BASE = "https://api.geckoterminal.com/api/v2";

export interface CgTokenAttributes {
  address: string;
  name: string;
  symbol: string;
  decimals: number;
  image_url?: string;
  coingecko_coin_id?: string;
  total_supply?: string;
  price_usd?: string;
  fdv_usd?: string;
  market_cap_usd?: string;
  total_reserve_in_usd?: string;
  volume_usd?: { h24?: string };
}

export interface CgPoolAttributes {
  base_token_price_usd?: string;
  quote_token_price_usd?: string;
  address: string;
  name: string;
  pool_created_at?: string;
  fdv_usd?: string;
  market_cap_usd?: string;
  price_change_percentage?: { h24?: string; h6?: string; h1?: string; m5?: string };
  volume_usd?: { h24?: string };
  reserve_in_usd?: string;
}

export interface CgPool {
  id: string;
  type: string;
  attributes: CgPoolAttributes;
  relationships?: {
    base_token?: { data: { id: string; type: string } };
    quote_token?: { data: { id: string; type: string } };
  };
}

export interface CgTradeAttributes {
  block_number?: number;
  block_timestamp?: string;
  tx_hash?: string;
  tx_from_address?: string;
  price_from_in_currency_token?: string;
  price_to_in_currency_token?: string;
  price_from_in_usd?: string;
  price_to_in_usd?: string;
  kind?: "buy" | "sell";
  volume_in_usd?: string;
  from_token_amount?: string;
  to_token_amount?: string;
}

export interface CgTrade {
  id: string;
  type: string;
  attributes: CgTradeAttributes;
}

export interface CgTokenResponse {
  data: {
    id: string;
    type: string;
    attributes: CgTokenAttributes;
    relationships?: { top_pools?: { data: { id: string; type: string }[] } };
  };
}

export interface CgPoolsResponse {
  data: CgPool[];
}

export interface CgTradesResponse {
  data: CgTrade[];
}

// ---- tiny TTL cache (shared by browser + server route) ----
const cache = new Map<string, { at: number; value: unknown }>();
const TTL_MS = 60_000;

function cacheGet<T>(key: string): T | null {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as T;
  cache.delete(key);
  return null;
}

function cacheSet(key: string, value: unknown) {
  if (cache.size > 200) cache.clear();
  cache.set(key, { at: Date.now(), value });
}

export function cgBase(isPro: boolean): string {
  return isPro ? CG_PRO_BASE : CG_PUBLIC_BASE;
}

/** Raw fetch against a CoinGecko onchain path. `apiKey` is server-only. */
export async function cgFetch<T>(
  path: string,
  opts: { apiKey?: string; base?: string } = {},
): Promise<T> {
  const base = opts.base ?? cgBase(Boolean(opts.apiKey));
  const key = `${base}${path}`;
  const cached = cacheGet<T>(key);
  if (cached) return cached;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.apiKey) headers["x-cg-pro-api-key"] = opts.apiKey;
  const res = await fetch(`${base}${path}`, { headers });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`CoinGecko ${res.status}: ${text.slice(0, 200) || res.statusText}`);
  }
  const json = (await res.json()) as T;
  cacheSet(key, json);
  return json;
}

/** True when the error is CoinGecko's "no API key" 401. */
export function isMissingKeyError(e: unknown): boolean {
  return e instanceof Error && e.message.includes("CoinGecko 401");
}

/**
 * Token info. With an API key this is CoinGecko Pro; without one,
 * CoinGecko Onchain now answers 401, so fall back to GeckoTerminal
 * (CoinGecko's own DEX-data product, same response shape, no key).
 * Returns the data plus which provider served it.
 */
export async function getToken(
  address: string,
  apiKey?: string,
): Promise<{ token: CgTokenResponse; source: "coingecko" | "geckoterminal" }> {
  const path = `/networks/solana/tokens/${address}`;
  if (apiKey) {
    return { token: await cgFetch<CgTokenResponse>(path, { apiKey }), source: "coingecko" };
  }
  try {
    return { token: await cgFetch<CgTokenResponse>(path), source: "coingecko" };
  } catch (e) {
    if (!isMissingKeyError(e)) throw e;
    return {
      token: await cgFetch<CgTokenResponse>(path, { base: GT_PUBLIC_BASE }),
      source: "geckoterminal",
    };
  }
}

/**
 * Pools for a token. With an API key this is CoinGecko Pro; without one,
 * CoinGecko answers 401, so fall back to GeckoTerminal (CoinGecko's own
 * DEX-data product, same response shape, no key needed).
 * Returns the data plus which provider served it.
 */
export async function getTokenPools(
  address: string,
  apiKey?: string,
): Promise<{ pools: CgPoolsResponse; source: "coingecko" | "geckoterminal" }> {
  const path = `/networks/solana/tokens/${address}/pools`;
  if (apiKey) {
    return { pools: await cgFetch<CgPoolsResponse>(path, { apiKey }), source: "coingecko" };
  }
  try {
    return { pools: await cgFetch<CgPoolsResponse>(path), source: "coingecko" };
  } catch (e) {
    if (!isMissingKeyError(e)) throw e;
    return {
      pools: await cgFetch<CgPoolsResponse>(path, { base: GT_PUBLIC_BASE }),
      source: "geckoterminal",
    };
  }
}

export async function getPoolTrades(
  poolAddress: string,
  apiKey?: string,
): Promise<CgTradesResponse> {
  const path = `/networks/solana/pools/${poolAddress}/trades`;
  if (apiKey) return cgFetch<CgTradesResponse>(path, { apiKey });
  try {
    return await cgFetch<CgTradesResponse>(path);
  } catch (e) {
    if (!isMissingKeyError(e)) throw e;
    return cgFetch<CgTradesResponse>(path, { base: GT_PUBLIC_BASE });
  }
}
