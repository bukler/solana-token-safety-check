"use client";

import { useCallback, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { runSafetyCheck, verdictLabel, type SafetyReport } from "@/lib/check";
import { downloadShareCard } from "@/lib/shareCard";
import WalletMode from "@/components/WalletMode";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ||
  "https://bukler.github.io/solana-token-safety-check";

const EXAMPLES = [
  { label: "SOL", address: "So11111111111111111111111111111111111111112" },
  { label: "USDC", address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  { label: "BONK", address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
];

const LEVEL_CN = { pass: "通过", caution: "注意", danger: "危险", unknown: "未知" } as const;

export default function Home() {
  const [tab, setTab] = useState<"check" | "wallet">("check");
  const [address, setAddress] = useState("");
  const [report, setReport] = useState<SafetyReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const run = useCallback(async (addr: string) => {
    const a = addr.trim();
    try {
      new PublicKey(a);
    } catch {
      setError("地址格式不对：请输入 Solana 代币 mint 地址（base58，32 字节）。");
      return;
    }
    setLoading(true);
    setError("");
    setReport(null);
    try {
      // Prefer the server proxy (/api/check) when it exists (local dev and
      // the Vercel deployment): it can use the CoinGecko API key and
      // caches. On the static GitHub Pages demo there is no server, so
      // /api/check 404s and we fall back to direct browser calls.
      let r: SafetyReport | null = null;
      try {
        const res = await fetch(`/api/check?address=${encodeURIComponent(a)}`);
        if (res.ok) r = (await res.json()) as SafetyReport;
      } catch {
        r = null;
      }
      if (!r) r = await runSafetyCheck(a);
      setReport(r);
    } catch (e) {
      setError(
        `查询失败：${e instanceof Error ? e.message : String(e)}。CoinGecko 公开接口有调用频率限制，稍等 30 秒再试。`,
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const checkFromWallet = useCallback(
    (mint: string) => {
      setTab("check");
      setAddress(mint);
      run(mint);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [run],
  );

  const copy = useCallback(async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setCopied("");
    }
  }, []);

  const blinkUrl = report
    ? `${SITE_URL}/api/actions/check?address=${report.address}`
    : "";

  return (
    <main className="page">
      <header className="hero">
        <div className="badge">Superteam × CoinGecko × Solana · Long Tail Hackathon · Consumer Apps</div>
        <h1>买币之前，先安检一次</h1>
        <p className="lede">
          粘贴 Solana 代币地址，30 秒内出一份红绿灯报告：流动性、池龄、增发 / 冻结权限、
          持有人集中度、近期大额卖出。每个结论都附带触发它的具体数字，不靠黑盒分数。
        </p>
        <div className="tabs">
          <button className={tab === "check" ? "tab active" : "tab"} onClick={() => setTab("check")}>
            查币安检
          </button>
          <button className={tab === "wallet" ? "tab active" : "tab"} onClick={() => setTab("wallet")}>
            我的钱包
          </button>
        </div>
      </header>

      {tab === "check" ? (
        <section className="card">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(address);
            }}
          >
            <label htmlFor="addr">Solana 代币地址（mint address）</label>
            <div className="form-row">
              <input
                id="addr"
                ref={inputRef}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="例如 So11111111111111111111111111111111111111112"
                spellCheck={false}
                autoComplete="off"
              />
              <button className="btn primary" type="submit" disabled={loading}>
                {loading ? "安检中…" : "一键安检"}
              </button>
            </div>
          </form>
          <div className="examples">
            试试：
            {EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                className="chip"
                type="button"
                onClick={() => {
                  setAddress(ex.address);
                  run(ex.address);
                }}
              >
                {ex.label}
              </button>
            ))}
          </div>
          {error && <p className="error">{error}</p>}
          {loading && (
            <p className="muted">
              正在查询 CoinGecko 池子数据与 Solana 链上 mint 信息…
            </p>
          )}
        </section>
      ) : (
        <WalletMode onCheck={checkFromWallet} />
      )}

      {report && tab === "check" && (
        <section className="card report">
          <div className={`verdict ${report.verdict.toLowerCase()}`}>
            <div>
              <div className="verdict-label">{verdictLabel(report.verdict)}</div>
              <div className="verdict-sub">
                {report.name} ({report.symbol}) · 综合评分 {report.score} / 100
              </div>
            </div>
            <div className="verdict-score">{report.score}</div>
          </div>

          <div className="stat-grid">
            <div className="stat">
              <div className="stat-label">价格</div>
              <div className="stat-value">
                {report.priceUsd !== null
                  ? `$${report.priceUsd < 0.01 ? report.priceUsd.toFixed(6) : report.priceUsd.toFixed(4)}`
                  : "—"}
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">24h 涨跌</div>
              <div className={`stat-value ${report.priceChange24h !== null && report.priceChange24h < 0 ? "down" : "up"}`}>
                {report.priceChange24h !== null
                  ? `${report.priceChange24h >= 0 ? "+" : ""}${report.priceChange24h.toFixed(1)}%`
                  : "—"}
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">24h 交易量</div>
              <div className="stat-value">
                {report.volume24h !== null ? `$${report.volume24h.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : "—"}
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">FDV / 市值</div>
              <div className="stat-value">
                {report.fdvUsd !== null ? `$${report.fdvUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}` : "—"}
              </div>
            </div>
          </div>

          <h3>逐项检查（每个结论都有数据依据）</h3>
          <table className="checks">
            <tbody>
              {report.checks.map((c) => (
                <tr key={c.id}>
                  <td>
                    <span className={`dot ${c.level}`} />
                    <b>{c.label}</b>
                    <span className={`pill ${c.level}`}>{LEVEL_CN[c.level]}</span>
                  </td>
                  <td>
                    <div>{c.evidence}</div>
                    <div className="muted small">{c.detail}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="actions">
            <button className="btn primary" onClick={() => downloadShareCard(report)}>
              下载报告卡（PNG，可发 X / 抖音）
            </button>
            <button
              className="btn"
              onClick={() =>
                copy(`solana-action:${blinkUrl}`, "blink")
              }
            >
              {copied === "blink" ? "已复制 Blink 链接" : "复制 Blink 链接"}
            </button>
            <button
              className="btn"
              onClick={() => copy(window.location.href, "page")}
            >
              {copied === "page" ? "已复制页面链接" : "复制页面链接"}
            </button>
          </div>
          <p className="muted small">
            检查时间 {new Date(report.checkedAt).toLocaleString("zh-CN")} ·
            代币数据：{report.tokenSource === "coingecko" ? "CoinGecko" : report.tokenSource === "geckoterminal" ? "GeckoTerminal（CoinGecko 旗下，无 key 时的备用源）" : "✗"} ·
            池子/交易：{report.poolsSource === "coingecko" ? "CoinGecko" : report.poolsSource === "geckoterminal" ? "GeckoTerminal" : "✗"} ·
            Solana RPC {report.sources.solana ? "✓" : "✗"}
          </p>
        </section>
      )}

      <section className="card">
        <h2>评分规则（透明可验证）</h2>
        <ul className="rules">
          <li>从 100 分起步：每个「危险」项 −25 分，每个「注意」项 −10 分，最低 0 分。「未知」项表示数据暂时不可用，不计入评分，但会明确标出。</li>
          <li>任一「危险」→ 总 verdict 为「危险」；无危险但有「注意」→「谨慎」；全部通过 →「通过」。</li>
          <li>流动性：最大池 ≥ $100K 通过，$10K–$100K 注意，&lt; $10K 危险。取 24h 交易量最大的池为代表池。</li>
          <li>池龄：≥ 90 天通过，7–90 天注意，&lt; 7 天危险。</li>
          <li>增发权限：已放弃通过；未放弃时，未知代币为危险，CoinGecko 收录的知名代币（流动性 ≥ $1M 且池龄 ≥ 90 天，如 USDC）为注意——发行方持有增发权是合规稳定币的正常设计，但仍需信任发行方。冻结权限：已放弃通过，未放弃注意。</li>
          <li>持有人集中度：Top 10 占比 &lt; 20% 通过，20–40% 注意，&gt; 40% 危险。</li>
          <li>近期大额卖出：单笔卖出 ≥ max($10K, 池子 24h 量的 1%) 才算「大额」；24h 内 0 笔通过，1–2 笔注意，≥ 3 笔危险。</li>
        </ul>
        <p className="muted small">
          本工具只做风险提示，不构成投资建议。数据来自 CoinGecko 与 Solana 公共节点，
          仅供参考；新币、低流动性币种的数据可能不完整。
        </p>
      </section>

      <footer className="footer">
        <p>
          Data by <a href="https://www.coingecko.com/" target="_blank" rel="noreferrer">CoinGecko</a> ·
          Built for the Superteam × CoinGecko × Solana Long Tail Hackathon (Consumer Apps) ·
          项目于 2026 年 12 月 5 日新建，仅投 Consumer Apps 一个赛道。
        </p>
      </footer>
    </main>
  );
}
