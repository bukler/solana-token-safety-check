import type { Metadata } from "next";
import "./globals.css";
import SolanaWalletProvider from "@/components/WalletProvider";

export const metadata: Metadata = {
  title: "Solana 代币买前安检 | Token Safety Check",
  description:
    "买任何 Solana 代币之前，先贴地址查一次安检：流动性、池龄、增发/冻结权限、持有人集中度、近期大额卖出，一份红绿灯报告。数据来自 CoinGecko。",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN">
      <body>
        <SolanaWalletProvider>{children}</SolanaWalletProvider>
      </body>
    </html>
  );
}
