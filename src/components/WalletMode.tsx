"use client";

import { useCallback, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { getToken, getTokenPools } from "@/lib/coingecko";
import { runSafetyCheck, type Verdict } from "@/lib/check";

interface Holding {
  mint: string;
  symbol: string;
  name: string;
  balance: number;
  priceUsd: number | null;
  change24h: number | null;
  valueUsd: number | null;
  imageUrl?: string;
}

const VERDICT_CN: Record<Verdict, string> = {
  PASS: "通过",
  CAUTION: "谨慎",
  DANGER: "危险",
};

export default function WalletMode({ onCheck }: { onCheck: (mint: string) => void }) {
  const { connection } = useConnection();
  const { publicKey, connected } = useWallet();
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState<string | null>(null);
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});

  const load = useCallback(async () => {
    if (!publicKey) return;
    setLoading(true);
    setError("");
    try {
      const res = await connection.getParsedTokenAccountsByOwner(publicKey, {
        programId: TOKEN_PROGRAM_ID,
      });
      const accounts = res.value
        .map((a) => {
          const info = a.account.data.parsed?.info;
          return {
            mint: info?.mint as string,
            balance: Number(info?.tokenAmount?.uiAmountString ?? 0),
          };
        })
        .filter((a) => a.balance > 0);
      const priced: Holding[] = [];
      for (const a of accounts) {
        try {
          const [tokenRes, { pools }] = await Promise.all([
            getToken(a.mint),
            getTokenPools(a.mint),
          ]);
          const t = tokenRes.token.data.attributes;
          const top = [...(pools.data ?? [])].sort(
            (x, y) =>
              Number(y.attributes.reserve_in_usd ?? 0) -
              Number(x.attributes.reserve_in_usd ?? 0),
          )[0];
          const price = t.price_usd ? Number(t.price_usd) : null;
          priced.push({
            mint: a.mint,
            symbol: t.symbol,
            name: t.name,
            balance: a.balance,
            priceUsd: price,
            change24h: top?.attributes.price_change_percentage?.h24
              ? Number(top.attributes.price_change_percentage.h24)
              : null,
            valueUsd: price !== null ? price * a.balance : null,
            imageUrl: t.image_url,
          });
        } catch {
          priced.push({
            mint: a.mint,
            symbol: a.mint.slice(0, 4) + "…",
            name: "未知代币（CoinGecko 无数据）",
            balance: a.balance,
            priceUsd: null,
            change24h: null,
            valueUsd: null,
          });
        }
      }
      priced.sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
      setHoldings(priced);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [connection, publicKey]);

  const quickCheck = useCallback(async (mint: string) => {
    setChecking(mint);
    try {
      const r = await runSafetyCheck(mint);
      setVerdicts((v) => ({ ...v, [mint]: r.verdict }));
    } catch {
      setError("安检失败，请稍后重试");
    } finally {
      setChecking(null);
    }
  }, []);

  const total = holdings.reduce((s, h) => s + (h.valueUsd ?? 0), 0);
  const totalChange = holdings.reduce(
    (s, h) => s + (h.valueUsd ?? 0) * ((h.change24h ?? 0) / 100),
    0,
  );

  return (
    <div className="card">
      <h2>我的钱包</h2>
      <p className="muted">
        连接钱包后，列出你持有的 SPL 代币与持仓价值（按 CoinGecko 价格计算）。
        盈亏没有买入价数据，这里用 <b>24h 价值变化</b>呈现，不编造成本价。
        钱包只读，不会发起任何交易。
      </p>
      <div className="wallet-row">
        <WalletMultiButton />
        {connected && (
          <button className="btn" onClick={load} disabled={loading}>
            {loading ? "读取中…" : holdings.length ? "刷新持仓" : "读取我的持仓"}
          </button>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {connected && holdings.length > 0 && (
        <>
          <div className="stat-grid">
            <div className="stat">
              <div className="stat-label">持仓总价值</div>
              <div className="stat-value">${total.toLocaleString("en-US", { maximumFractionDigits: 2 })}</div>
            </div>
            <div className="stat">
              <div className="stat-label">24h 价值变化</div>
              <div className={`stat-value ${totalChange >= 0 ? "up" : "down"}`}>
                {totalChange >= 0 ? "+" : ""}${totalChange.toLocaleString("en-US", { maximumFractionDigits: 2 })}
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">持有代币数</div>
              <div className="stat-value">{holdings.length}</div>
            </div>
          </div>
          <table className="holdings">
            <thead>
              <tr>
                <th>代币</th>
                <th>数量</th>
                <th>价格</th>
                <th>价值</th>
                <th>24h</th>
                <th>安检</th>
              </tr>
            </thead>
            <tbody>
              {holdings.map((h) => (
                <tr key={h.mint}>
                  <td>
                    {h.imageUrl && <img src={h.imageUrl} alt="" className="coin-img" />}
                    <b>{h.symbol}</b> <span className="muted">{h.name}</span>
                  </td>
                  <td>{h.balance.toLocaleString("en-US", { maximumFractionDigits: 4 })}</td>
                  <td>{h.priceUsd !== null ? `$${h.priceUsd < 0.01 ? h.priceUsd.toFixed(6) : h.priceUsd.toFixed(4)}` : "—"}</td>
                  <td>{h.valueUsd !== null ? `$${h.valueUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "—"}</td>
                  <td className={h.change24h !== null && h.change24h < 0 ? "down" : "up"}>
                    {h.change24h !== null ? `${h.change24h >= 0 ? "+" : ""}${h.change24h.toFixed(1)}%` : "—"}
                  </td>
                  <td>
                    {verdicts[h.mint] ? (
                      <span className={`pill ${verdicts[h.mint].toLowerCase()}`}>
                        {VERDICT_CN[verdicts[h.mint]]}
                      </span>
                    ) : (
                      <button
                        className="btn small"
                        disabled={checking === h.mint}
                        onClick={() => quickCheck(h.mint)}
                      >
                        {checking === h.mint ? "查…" : "安检"}
                      </button>
                    )}
                    <button className="btn small ghost" onClick={() => onCheck(h.mint)}>
                      详情
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {connected && !loading && holdings.length === 0 && (
        <p className="muted">钱包里没有余额大于 0 的 SPL 代币，或尚未读取。</p>
      )}
      {!connected && <p className="muted">请先连接钱包（支持 Phantom 等 Solana 钱包）。</p>}
    </div>
  );
}
