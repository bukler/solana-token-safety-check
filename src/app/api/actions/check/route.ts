// Solana Action (Blink) for the token safety check.
// GET  /api/actions/check?address=<mint>  -> Action metadata
// POST /api/actions/check?address=<mint>  -> run the check, return a
//        0-SOL memo transaction + a message carrying the verdict.
//
// Why a transaction at all? The Actions spec requires POST to return a
// signable transaction — a message-only response is not supported.
// So the POST returns a transaction with a single Memo instruction
// (no SOL is transferred; the user only pays the ~0.000005 SOL network
// fee) and the full verdict in the `message` field, plus a `links.next`
// completed action that shows the verdict after signing.
import {
  ActionGetResponse,
  ActionPostRequest,
  ActionPostResponse,
  ACTIONS_CORS_HEADERS,
  createPostResponse,
  MEMO_PROGRAM_ID,
} from "@solana/actions";
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { runSafetyCheck, verdictLabel } from "@/lib/check";
import { SOLANA_RPC_URL } from "@/lib/solana";

function siteUrl(req: Request): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ||
    new URL(req.url).origin ||
    "https://bukler.github.io/solana-token-safety-check"
  );
}

function iconUrl(req: Request): string {
  return `${siteUrl(req)}/icon.svg`;
}

function getAddress(req: Request): string | null {
  const { searchParams } = new URL(req.url);
  return searchParams.get("address");
}

export async function GET(req: Request) {
  const address = getAddress(req);
  const payload: ActionGetResponse = {
    type: "action",
    icon: iconUrl(req),
    title: "Solana 代币买前安检",
    description:
      "买币之前先查一次：流动性、池龄、增发/冻结权限、持有人集中度、近期大额卖出，一份红绿灯报告。数据来自 CoinGecko。",
    label: "安检",
    links: {
      actions: [
        {
          type: "transaction",
          label: "安检这个代币",
          href: `/api/actions/check?address=${address ?? "{address}"}`,
          parameters: address
            ? []
            : [
                {
                  type: "text",
                  name: "address",
                  label: "Solana 代币地址",
                  required: true,
                },
              ],
        },
      ],
    },
  };
  return Response.json(payload, { headers: ACTIONS_CORS_HEADERS });
}

export async function OPTIONS() {
  return new Response(null, { headers: ACTIONS_CORS_HEADERS });
}

export async function POST(req: Request) {
  const address = getAddress(req);
  if (!address) {
    return Response.json(
      { message: "Missing ?address=<solana mint address>" },
      { status: 400, headers: ACTIONS_CORS_HEADERS },
    );
  }
  let account: PublicKey;
  try {
    const body: ActionPostRequest = await req.json();
    account = new PublicKey(body.account);
  } catch {
    return Response.json(
      { message: "Invalid request: missing wallet account" },
      { status: 400, headers: ACTIONS_CORS_HEADERS },
    );
  }

  // Run the same check the web app runs.
  let verdict = "查询失败";
  let message = "";
  try {
    const report = await runSafetyCheck(address, {
      apiKey: process.env.COINGECKO_API_KEY,
    });
    verdict = `${verdictLabel(report.verdict)} ${report.score}/100`;
    const worst = report.checks
      .filter((c) => c.level === "danger" || c.level === "caution")
      .map((c) => `${c.label}：${c.evidence}`)
      .join("；");
    const unknown = report.checks
      .filter((c) => c.level === "unknown")
      .map((c) => c.label)
      .join("、");
    message =
      `${report.name} (${report.symbol}) 安检：${verdict}。` +
      (worst ? `注意：${worst}` : "可验证的检查全部通过。") +
      (unknown ? `（${unknown}数据暂时不可用，未计入评分。）` : "") +
      " 仅供参考，不构成投资建议。";
  } catch (e) {
    message = `安检查询失败：${e instanceof Error ? e.message : String(e)}。请稍后重试。`;
  }

  // 0-SOL memo transaction: no funds move, only the network fee.
  const connection = new Connection(SOLANA_RPC_URL, "confirmed");
  const { blockhash, lastValidBlockHeight } =
    await connection.getLatestBlockhash();
  const tx = new Transaction({
    feePayer: account,
    blockhash,
    lastValidBlockHeight,
  }).add(
    new TransactionInstruction({
      programId: new PublicKey(MEMO_PROGRAM_ID),
      keys: [],
      data: Buffer.from(
        `Token safety check ${address.slice(0, 8)}: ${verdict}`,
        "utf-8",
      ),
    }),
  );

  const payload: ActionPostResponse = await createPostResponse({
    fields: {
      type: "transaction",
      transaction: tx,
      message,
      links: {
        next: {
          type: "inline",
          action: {
            type: "completed",
            icon: iconUrl(req),
            title: "安检完成",
            description: message,
            label: "完成",
          },
        },
      },
    },
  });
  return Response.json(payload, { headers: ACTIONS_CORS_HEADERS });
}
