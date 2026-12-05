// Client-side share-card renderer: draws the safety report onto a
// 1200x675 canvas (X / Douyin friendly) and downloads it as PNG.
// No server needed, no personal data leaves the browser.
import type { SafetyReport } from "./check";
import { fmtUsd, verdictLabel } from "./check";

const VERDICT_STYLE: Record<string, { bg: string; fg: string; label: string }> = {
  PASS: { bg: "#16a34a", fg: "#ffffff", label: "通过 PASS" },
  CAUTION: { bg: "#d97706", fg: "#ffffff", label: "谨慎 CAUTION" },
  DANGER: { bg: "#dc2626", fg: "#ffffff", label: "危险 DANGER" },
};

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawShareCard(report: SafetyReport): HTMLCanvasElement {
  const W = 1200;
  const H = 675;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const v = VERDICT_STYLE[report.verdict];

  // Background
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, "#0f172a");
  grad.addColorStop(1, "#1e1b4b");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Header
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 28px system-ui, sans-serif";
  ctx.fillText("SOLANA 代币买前安检  ·  TOKEN SAFETY CHECK", 56, 64);

  // Token name + symbol
  ctx.fillStyle = "#f8fafc";
  ctx.font = "700 64px system-ui, sans-serif";
  const title = `${report.name} (${report.symbol})`;
  ctx.fillText(title.slice(0, 26), 56, 150);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "400 26px monospace, sans-serif";
  ctx.fillText(
    `${report.address.slice(0, 8)}…${report.address.slice(-8)}`,
    56,
    196,
  );

  // Verdict badge
  ctx.fillStyle = v.bg;
  roundRect(ctx, 56, 232, 360, 92, 16);
  ctx.fill();
  ctx.fillStyle = v.fg;
  ctx.font = "800 44px system-ui, sans-serif";
  ctx.fillText(v.label, 84, 292);

  // Score
  ctx.fillStyle = "#f8fafc";
  ctx.font = "800 72px system-ui, sans-serif";
  const scoreText = `${report.score}`;
  const scoreWidth = ctx.measureText(scoreText).width;
  ctx.fillText(scoreText, 460, 300);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "400 28px system-ui, sans-serif";
  ctx.fillText("/ 100", 460 + scoreWidth + 14, 300);

  // Price line
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "400 30px system-ui, sans-serif";
  const price =
    report.priceUsd !== null
      ? `$${report.priceUsd < 0.01 ? report.priceUsd.toFixed(6) : report.priceUsd.toFixed(4)}`
      : "—";
  const chg =
    report.priceChange24h !== null
      ? `  24h ${report.priceChange24h >= 0 ? "+" : ""}${report.priceChange24h.toFixed(1)}%`
      : "";
  const vol =
    report.volume24h !== null ? `  24h 量 $${fmtUsd(report.volume24h)}` : "";
  ctx.fillText(`价格 ${price}${chg}${vol}`, 56, 372);

  // Evidence lines (first 4 checks)
  ctx.font = "400 28px system-ui, sans-serif";
  let y = 440;
  for (const c of report.checks.slice(0, 4)) {
    const dot = c.level === "pass" ? "#22c55e" : c.level === "caution" ? "#f59e0b" : c.level === "danger" ? "#ef4444" : "#64748b";
    ctx.fillStyle = dot;
    ctx.beginPath();
    ctx.arc(70, y - 9, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#e2e8f0";
    const line = `${c.label}：${c.evidence}`;
    ctx.fillText(line.slice(0, 52), 96, y);
    y += 44;
  }

  // Footer
  ctx.fillStyle = "#64748b";
  ctx.font = "400 24px system-ui, sans-serif";
  ctx.fillText(
    `Data: CoinGecko · Solana  ·  ${new Date(report.checkedAt).toLocaleDateString("zh-CN")}  ·  本报告仅供参考，不构成投资建议`,
    56,
    636,
  );

  return canvas;
}

export function downloadShareCard(report: SafetyReport) {
  const canvas = drawShareCard(report);
  const a = document.createElement("a");
  a.download = `safety-check-${report.symbol}-${report.verdict}.png`;
  a.href = canvas.toDataURL("image/png");
  a.click();
}
