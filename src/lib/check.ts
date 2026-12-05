// Core safety-check logic, shared by the browser UI, the /api/check proxy
// and the Blink endpoint. Every conclusion carries the number that
// triggered it — no black-box score.
//
// Scoring (transparent, shown next to each check):
//   start at 100; each DANGER check -25, each CAUTION check -10, floor 0.
//   "unknown" (data unavailable) costs nothing but is shown explicitly.
//   Verdict: any DANGER -> DANGER; else any CAUTION -> CAUTION; else PASS.

import {
  getPoolTrades,
  getToken,
  getTokenPools,
  type CgPool,
} from "./coingecko";
import { getMintInfo, getTopHolders } from "./solana";

export type Level = "pass" | "caution" | "danger" | "unknown";
export type Verdict = "PASS" | "CAUTION" | "DANGER";

export interface CheckItem {
  id: string;
  label: string;
  level: Level;
  /** The exact value that triggered the level. */
  evidence: string;
  detail: string;
}

export interface SafetyReport {
  address: string;
  name: string;
  symbol: string;
  imageUrl?: string;
  decimals: number;
  priceUsd: number | null;
  priceChange24h: number | null;
  volume24h: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  topPoolAddress: string | null;
  topPoolName: string | null;
  score: number;
  verdict: Verdict;
  checks: CheckItem[];
  checkedAt: string;
  /** How many of the data sources actually answered. */
  sources: { coingecko: boolean; solana: boolean };
  /** Which provider served the pools/trades data. */
  poolsSource: "coingecko" | "geckoterminal" | null;
  /** Which provider served the token info. */
  tokenSource: "coingecko" | "geckoterminal" | null;
}

export interface CheckOptions {
  /** Server-only CoinGecko Pro key; omit in the browser (public endpoints). */
  apiKey?: string;
}

const levelOf = (v: number, passAt: number, cautionAt: number): Level =>
  v >= passAt ? "pass" : v >= cautionAt ? "caution" : "danger";

function poolAgeDays(pool: CgPool | undefined): number | null {
  if (!pool?.attributes.pool_created_at) return null;
  const created = new Date(pool.attributes.pool_created_at).getTime();
  if (Number.isNaN(created)) return null;
  return (Date.now() - created) / 86_400_000;
}

export async function runSafetyCheck(
  address: string,
  opts: CheckOptions = {},
): Promise<SafetyReport> {
  const checks: CheckItem[] = [];
  const sources = { coingecko: false, solana: false };
  let name = "Unknown token";
  let symbol = "???";
  let imageUrl: string | undefined;
  let coingeckoCoinId: string | undefined;
  let decimals = 0;
  let priceUsd: number | null = null;
  let priceChange24h: number | null = null;
  let volume24h: number | null = null;
  let fdvUsd: number | null = null;
  let marketCapUsd: number | null = null;
  let topPool: CgPool | undefined;
  let topPoolAddress: string | null = null;
  let topPoolName: string | null = null;
  let poolsSource: SafetyReport["poolsSource"] = null;
  let tokenSource: SafetyReport["tokenSource"] = null;

  // ---- CoinGecko: token info (Pro with a key, else GeckoTerminal fallback) ----
  let tokenFailed = false;
  try {
    const { token, source } = await getToken(address, opts.apiKey);
    tokenSource = source;
    sources.coingecko = source === "coingecko";
    const t = token.data.attributes;
    name = t.name;
    symbol = t.symbol;
    imageUrl = t.image_url;
    coingeckoCoinId = t.coingecko_coin_id;
    decimals = t.decimals;
    priceUsd = t.price_usd ? Number(t.price_usd) : null;
    fdvUsd = t.fdv_usd ? Number(t.fdv_usd) : null;
    marketCapUsd = t.market_cap_usd ? Number(t.market_cap_usd) : null;
  } catch (e) {
    tokenFailed = true;
    checks.push({
      id: "coingecko",
      label: "CoinGecko 数据",
      level: "danger",
      evidence: "CoinGecko / GeckoTerminal 均未返回该代币",
      detail: `两个数据源都没有这个地址的数据：${e instanceof Error ? e.message : String(e)}。可能是新币、未建池，或地址有误。`,
    });
  }

  // ---- Pools (CoinGecko Pro with a key, else GeckoTerminal fallback) ----
  // The most representative pool is the most-traded one, not the one
  // with the largest reserve (for WSOL the largest-reserve pool is an
  // obscure pair; the most-traded pool is the canonical SOL/USDC pool).
  try {
    const { pools, source } = await getTokenPools(address, opts.apiKey);
    poolsSource = source;
    const sorted = [...(pools.data ?? [])].sort(
      (a, b) =>
        Number(b.attributes.volume_usd?.h24 ?? 0) -
          Number(a.attributes.volume_usd?.h24 ?? 0) ||
        Number(b.attributes.reserve_in_usd ?? 0) -
          Number(a.attributes.reserve_in_usd ?? 0),
    );
    topPool = sorted[0];
    if (topPool) {
      topPoolAddress = topPool.attributes.address;
      topPoolName = topPool.attributes.name;
      priceChange24h = topPool.attributes.price_change_percentage?.h24
        ? Number(topPool.attributes.price_change_percentage.h24)
        : null;
      volume24h = topPool.attributes.volume_usd?.h24
        ? Number(topPool.attributes.volume_usd.h24)
        : null;
    }
  } catch (e) {
    if (!tokenFailed) {
      checks.push({
        id: "pools",
        label: "池子数据",
        level: "unknown",
        evidence: "池子列表暂时不可用",
        detail: `无法读取该代币的池子：${e instanceof Error ? e.message : String(e)}。流动性与池龄两项无法验证，不计入评分。`,
      });
    }
  }

  // ---- 1. Liquidity (top pool reserve in USD) ----
  if (topPool) {
    const liq = Number(topPool.attributes.reserve_in_usd ?? 0);
    const level = levelOf(liq, 100_000, 10_000);
    checks.push({
      id: "liquidity",
      label: "流动性",
      level,
      evidence: `最大池流动性 $${fmtUsd(liq)}（${topPoolName ?? "top pool"}）`,
      detail:
        level === "pass"
          ? "流动性充足，大额买卖滑点相对可控。"
          : level === "caution"
            ? "流动性偏薄，几千美元的单子就可能明显推高/压低价格。"
            : "流动性极低，价格极易被操纵，卖出时可能根本找不到对手盘。",
    });
  }

  // ---- 2. Pool age ----
  if (topPool) {
    const age = poolAgeDays(topPool);
    if (age !== null) {
      const level = levelOf(age, 90, 7);
      checks.push({
        id: "pool-age",
        label: "池龄",
        level,
        evidence: `最大池创建于 ${Math.floor(age)} 天前`,
        detail:
          level === "pass"
            ? "池子已运行超过 90 天，经受过市场波动。"
            : level === "caution"
              ? "池子还很新，历史表现不足以判断。"
              : "池子不到 7 天，典型的快跑（rug pull）高发期。",
      });
    }
  }

  // ---- 3/4. Mint & freeze authority (Solana RPC) ----
  // Nuance: for established, CoinGecko-listed tokens with deep liquidity
  // and an old pool (e.g. USDC), an unrenounced mint authority is the
  // issuer's normal design (Circle mints/burns USDC) — it is still a
  // trust assumption, so it counts as CAUTION, not DANGER. For an
  // unknown token it stays DANGER: the dev can inflate supply at will.
  let mintDecimals = decimals;
  try {
    const mint = await getMintInfo(address);
    sources.solana = true;
    mintDecimals = mint.decimals;
    const topLiq = topPool ? Number(topPool.attributes.reserve_in_usd ?? 0) : 0;
    const established =
      Boolean(coingeckoCoinId) && topLiq >= 1_000_000 && (poolAgeDays(topPool) ?? 0) >= 90;
    checks.push({
      id: "mint-authority",
      label: "增发权限 (mint authority)",
      level: mint.mintAuthority ? (established ? "caution" : "danger") : "pass",
      evidence: mint.mintAuthority
        ? established
          ? `未放弃，仍由 ${shortAddr(mint.mintAuthority)} 控制（该币为 CoinGecko 收录的知名代币，发行方持有增发权属正常设计，但仍需信任发行方）`
          : `未放弃，仍由 ${shortAddr(mint.mintAuthority)} 控制`
        : "已放弃（mint authority = null）",
      detail: mint.mintAuthority
        ? established
          ? "发行方仍可增发/销毁，这是 USDC 这类合规稳定币的正常机制，但你的持仓仍依赖发行方的信用。"
          : "项目方仍可凭空增发新币稀释你的持仓，这是最常见的跑路手段之一。"
        : "没人能再增发，供应量已锁死。",
    });
    checks.push({
      id: "freeze-authority",
      label: "冻结权限 (freeze authority)",
      level: mint.freezeAuthority ? "caution" : "pass",
      evidence: mint.freezeAuthority
        ? `未放弃，仍由 ${shortAddr(mint.freezeAuthority)} 控制`
        : "已放弃（freeze authority = null）",
      detail: mint.freezeAuthority
        ? "项目方可以冻结任意地址的持仓，你的币可能卖不出去。"
        : "没人能冻结持仓。",
    });

    // ---- 5. Holder concentration ----
    const holders = await getTopHolders(address, mint.supply);
    if (holders) {
      const level = levelOf(100 - holders.top10Pct, 80, 60); // invert: lower top10 = better
      checks.push({
        id: "holders",
        label: "持有人集中度",
        level,
        evidence: `Top 10 持有人占 ${holders.top10Pct.toFixed(1)}%（共 ${holders.holdersCount} 个大户地址被统计）`,
        detail:
          level === "pass"
            ? "筹码分散，单个大户砸盘的影响有限。"
            : level === "caution"
              ? "前 10 名持有超 20%，大户集中抛售会明显压价。"
              : "前 10 名持有超 40%，少数地址就能决定价格生死。",
      });
    } else {
      checks.push({
        id: "holders",
        label: "持有人集中度",
        level: "unknown",
        evidence: "Solana 公共 RPC 暂时不可用（常为限流），未能读取大户分布",
        detail: "持有人集中度无法验证，不计入评分。稍后重试通常可以恢复。",
      });
    }
  } catch {
    checks.push({
      id: "solana",
      label: "链上数据 (Solana RPC)",
      level: "caution",
      evidence: "无法读取 mint 账户",
      detail:
        "Solana 公共 RPC 未返回该 mint 的信息，mint/freeze 权限与持有人集中度无法验证。建议换个时间再查一次。",
    });
  }

  // ---- 6. Recent large sells (CoinGecko trades on the top pool) ----
  // A "large" sell is relative to the pool's own size: at least $10k AND
  // at least 1% of the pool's 24h volume. (For SOL, $200k sells are
  // routine noise; for a $50k-volume pool, a $10k sell is 20%.)
  if (topPoolAddress) {
    try {
      const trades = await getPoolTrades(topPoolAddress, opts.apiKey);
      const now = Date.now();
      const threshold = Math.max(10_000, (volume24h ?? 0) * 0.01);
      const sells = (trades.data ?? []).filter(
        (t) =>
          t.attributes.kind === "sell" &&
          t.attributes.block_timestamp &&
          now - new Date(t.attributes.block_timestamp).getTime() < 86_400_000,
      );
      const bigSells = sells.filter(
        (t) => Number(t.attributes.volume_in_usd ?? 0) >= threshold,
      );
      const level: Level =
        bigSells.length === 0 ? "pass" : bigSells.length <= 2 ? "caution" : "danger";
      const biggest = bigSells.reduce(
        (m, t) => Math.max(m, Number(t.attributes.volume_in_usd ?? 0)),
        0,
      );
      checks.push({
        id: "large-sells",
        label: "近期大额卖出（24h）",
        level,
        evidence:
          bigSells.length === 0
            ? `24h 内没有单笔 ≥ $${fmtUsd(threshold)} 的卖出（阈值 = max($10K, 24h 量的 1%)）`
            : `24h 内 ${bigSells.length} 笔单笔 ≥ $${fmtUsd(threshold)} 的卖出，最大一笔 $${fmtUsd(biggest)}`,
        detail:
          level === "pass"
            ? "最近 24 小时没有大户集中出货的迹象。"
            : level === "caution"
              ? "有大户在出货，但数量还不多，留意后续动向。"
              : "多笔大额卖出，大户正在集中离场。",
      });
    } catch {
      // Trades are a bonus signal; a failure must not fail the whole report.
      checks.push({
        id: "large-sells",
        label: "近期大额卖出（24h）",
        level: "unknown",
        evidence: "交易数据暂时不可用",
        detail: "CoinGecko 未返回该池的近期交易，大额卖出无法验证，不计入评分。",
      });
    }
  }

  // ---- Score & verdict ----
  let score = 100;
  for (const c of checks) {
    if (c.level === "danger") score -= 25;
    else if (c.level === "caution") score -= 10;
  }
  score = Math.max(0, score);
  const verdict: Verdict = checks.some((c) => c.level === "danger")
    ? "DANGER"
    : checks.some((c) => c.level === "caution")
      ? "CAUTION"
      : "PASS";

  return {
    address,
    name,
    symbol,
    imageUrl,
    decimals: mintDecimals,
    priceUsd,
    priceChange24h,
    volume24h,
    fdvUsd,
    marketCapUsd,
    topPoolAddress,
    topPoolName,
    score,
    verdict,
    checks,
    checkedAt: new Date().toISOString(),
    sources,
    poolsSource,
    tokenSource,
  };
}

export function fmtUsd(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toFixed(0);
}

export function shortAddr(a: string): string {
  return a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
}

export function verdictLabel(v: Verdict): string {
  return v === "PASS" ? "通过" : v === "CAUTION" ? "谨慎" : "危险";
}
