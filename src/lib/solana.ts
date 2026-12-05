// On-chain Solana reads via the public mainnet RPC.
// No key needed. Used for mint/freeze authority + holder concentration.
import { Connection, PublicKey } from "@solana/web3.js";

export const SOLANA_RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ||
  "https://api.mainnet-beta.solana.com";

let connection: Connection | null = null;

export function getConnection(): Connection {
  if (!connection) connection = new Connection(SOLANA_RPC_URL, "confirmed");
  return connection;
}

export interface MintInfo {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  supply: number;
  decimals: number;
}

export async function getMintInfo(mintAddress: string): Promise<MintInfo> {
  const conn = getConnection();
  const pubkey = new PublicKey(mintAddress);
  const info = await conn.getParsedAccountInfo(pubkey);
  const parsed = (info.value?.data as { parsed?: { info?: Record<string, unknown> } })
    ?.parsed?.info;
  if (!parsed || parsed.mintAuthority === undefined) {
    throw new Error("Mint account not found or not a token mint");
  }
  const supplyRes = await conn.getTokenSupply(pubkey);
  return {
    mintAuthority: (parsed.mintAuthority as string | null) ?? null,
    freezeAuthority: (parsed.freezeAuthority as string | null) ?? null,
    supply: Number(supplyRes.value.uiAmountString ?? 0),
    decimals: supplyRes.value.decimals,
  };
}

export interface HolderShare {
  address: string;
  amount: number;
  sharePct: number;
}

/** Top-10 holder concentration. Returns null when the RPC data is unusable. */
export async function getTopHolders(
  mintAddress: string,
  supply: number,
): Promise<{ top10Pct: number; top10: HolderShare[]; holdersCount: number } | null> {
  // The public RPC rate-limits getTokenLargestAccounts (429); retry once.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const conn = getConnection();
      const pubkey = new PublicKey(mintAddress);
      const largest = await conn.getTokenLargestAccounts(pubkey);
      if (!largest.value.length || supply <= 0) return null;
      const sorted = [...largest.value].sort(
        (a, b) => Number(b.uiAmountString ?? 0) - Number(a.uiAmountString ?? 0),
      );
      const top10 = sorted.slice(0, 10).map((a) => {
        const amount = Number(a.uiAmountString ?? 0);
        return {
          address: a.address.toBase58(),
          amount,
          sharePct: (amount / supply) * 100,
        };
      });
      const top10Pct = top10.reduce((s, h) => s + h.sharePct, 0);
      return { top10Pct, top10, holdersCount: largest.value.length };
    } catch {
      if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
    }
  }
  return null;
}
