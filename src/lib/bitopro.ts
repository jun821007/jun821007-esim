/** BitoPro 公開行情：USDT/TWD（無需 API Key） */

export type BitoproUsdtTwd = {
  lastPrice: number;
  pair: string;
};

export async function fetchBitoproUsdtTwd(): Promise<BitoproUsdtTwd> {
  const res = await fetch("https://api.bitopro.com/v3/tickers/usdt_twd", {
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`BitoPro 行情 HTTP ${res.status}`);
  const json = (await res.json()) as { data?: { lastPrice?: string; pair?: string } };
  const last = Number(json?.data?.lastPrice);
  if (!Number.isFinite(last) || last <= 0) throw new Error("BitoPro 回傳匯率無效");
  return { lastPrice: last, pair: json.data?.pair || "usdt_twd" };
}

/** 台幣總額 ÷ 匯率 → USDT，預設兩位小數 */
export function twdToUsdt(twd: number, rate: number): number {
  if (rate <= 0) throw new Error("匯率無效");
  return Math.round((twd / rate) * 100) / 100;
}
