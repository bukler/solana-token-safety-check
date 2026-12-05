// Server-side proxy for the safety check.
// GET /api/check?address=<mint>
// Runs the same check as the browser, but server-side so a CoinGecko
// Analyst API key can be used when COINGECKO_API_KEY is set (Pro
// endpoints); without a key it falls back to the public endpoints.
import { NextResponse } from "next/server";
import { runSafetyCheck } from "@/lib/check";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const address = searchParams.get("address");
  if (!address) {
    return NextResponse.json(
      { error: "Missing ?address=<solana mint address>" },
      { status: 400 },
    );
  }
  try {
    const report = await runSafetyCheck(address, {
      apiKey: process.env.COINGECKO_API_KEY,
    });
    return NextResponse.json(report, {
      headers: { "Cache-Control": "public, max-age=60" },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 502 },
    );
  }
}
