/** TRC20 USDT 入帳查詢（TronGrid 公開 API） */

export const USDT_TRC20_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

export type Trc20Incoming = {
  txId: string;
  amount: number;
  from: string;
  to: string;
  timestamp: number;
};

function trongridHeaders(): HeadersInit {
  const key = process.env.TRONGRID_API_KEY?.trim();
  return key ? { "TRON-PRO-API-KEY": key } : {};
}

function cents(n: number): number {
  return Math.round(n * 100);
}

/**
 * 查收款地址最近的 USDT TRC20 入帳。
 * amount 為人類可讀 USDT（6 位精度合約 ÷ 1e6）。
 */
export async function listIncomingUsdt(
  toAddress: string,
  opts?: { limit?: number; minTimestampMs?: number },
): Promise<Trc20Incoming[]> {
  const address = toAddress.trim();
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) {
    throw new Error("TRC20 收款地址格式不正確");
  }
  const limit = Math.min(200, Math.max(1, opts?.limit ?? 50));
  const url = new URL(`https://api.trongrid.io/v1/accounts/${address}/transactions/trc20`);
  url.searchParams.set("only_to", "true");
  url.searchParams.set("limit", String(limit));
  url.searchParams.set("contract_address", USDT_TRC20_CONTRACT);
  if (opts?.minTimestampMs) {
    url.searchParams.set("min_timestamp", String(opts.minTimestampMs));
  }

  const res = await fetch(url.toString(), {
    headers: trongridHeaders(),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`TronGrid HTTP ${res.status}`);
  const json = (await res.json()) as {
    data?: Array<{
      transaction_id?: string;
      from?: string;
      to?: string;
      value?: string;
      block_timestamp?: number;
      token_info?: { decimals?: number };
    }>;
  };
  const rows = Array.isArray(json.data) ? json.data : [];
  const out: Trc20Incoming[] = [];
  for (const r of rows) {
    const txId = String(r.transaction_id || "").trim();
    if (!txId) continue;
    const decimals = Number(r.token_info?.decimals ?? 6);
    const raw = Number(r.value);
    if (!Number.isFinite(raw)) continue;
    const amount = raw / 10 ** decimals;
    out.push({
      txId,
      amount: Math.round(amount * 1e6) / 1e6,
      from: String(r.from || ""),
      to: String(r.to || address),
      timestamp: Number(r.block_timestamp || 0),
    });
  }
  return out;
}

/** 找金額（分）完全相符、且尚未被其他訂單用過的入帳 */
export function findMatchingIncoming(
  incoming: Trc20Incoming[],
  expectUsdt: number,
  isTxUsed: (txId: string) => boolean,
): Trc20Incoming | null {
  const want = cents(expectUsdt);
  for (const tx of incoming) {
    if (cents(tx.amount) !== want) continue;
    if (isTxUsed(tx.txId)) continue;
    return tx;
  }
  return null;
}
