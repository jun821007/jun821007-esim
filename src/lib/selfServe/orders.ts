import crypto from "node:crypto";
import { fetchBitoproUsdtTwd, twdToUsdt } from "@/lib/bitopro";
import {
  createSelfServeOrder,
  findSelfServeOrder,
  isSelfServeUsdtAmountTaken,
  listUnusedTaiwan,
  type SelfServeOrderRow,
} from "@/lib/db";
import { telegramStoreId } from "@/lib/telegram/config";
import { getSelfServeSettings } from "./settings";

export type CreateSelfServeResult =
  | { ok: true; order: SelfServeOrderRow }
  | { ok: false; error: string };

function allocateUniqueUsdt(base: number): number {
  let start = Math.round(base * 100) / 100;
  if (start < 0.01) start = 0.01;
  for (let i = 0; i < 800; i++) {
    const candidate = Math.round((start + i * 0.01) * 100) / 100;
    if (!isSelfServeUsdtAmountTaken(candidate)) return candidate;
  }
  throw new Error("無法配置唯一收款金額，請稍後再試");
}

function expiresAtIso(minutes: number): string {
  const d = new Date(Date.now() + minutes * 60_000);
  // SQLite datetime 比較用 UTC 字串（與 datetime('now') 一致）
  return d.toISOString().replace("T", " ").replace(/\.\d{3}Z$/, "");
}

export async function createTaiwanSelfServeOrder(opts: {
  chatId: string;
  userId: string;
  username?: string | null;
  qty: number;
}): Promise<CreateSelfServeResult> {
  const settings = getSelfServeSettings();
  if (!settings.enabled) return { ok: false, error: "自助下單目前關閉" };
  if (!settings.trc20Address) return { ok: false, error: "尚未設定收款地址，請稍後再試" };

  const qty = Math.max(1, Math.min(5, Math.floor(opts.qty)));
  const storeId = telegramStoreId();
  const stock = listUnusedTaiwan(storeId, qty);
  if (stock.length < qty) {
    return { ok: false, error: `台灣卡庫存不足（需要 ${qty}，現有 ${stock.length}）` };
  }

  let rate: number;
  try {
    const ticker = await fetchBitoproUsdtTwd();
    rate = ticker.lastPrice;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "讀取匯率失敗" };
  }

  const effectiveRate = rate * (1 + settings.markupPercent / 100);
  const twdUnit = settings.twdUnit;
  const twdTotal = twdUnit * qty;
  const baseUsdt = twdToUsdt(twdTotal, effectiveRate);

  let usdtAmount: number;
  try {
    usdtAmount = allocateUniqueUsdt(baseUsdt);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "配置金額失敗" };
  }

  const id = crypto.randomBytes(8).toString("hex");
  createSelfServeOrder({
    id,
    chatId: opts.chatId,
    userId: opts.userId,
    username: opts.username ?? null,
    storeId,
    qty,
    twdUnit,
    twdTotal,
    usdtRate: Math.round(rate * 1000) / 1000,
    usdtAmount,
    expiresAt: expiresAtIso(settings.timeoutMinutes),
  });

  const order = findSelfServeOrder(id);
  if (!order) return { ok: false, error: "建立訂單失敗" };
  return { ok: true, order };
}

export function formatPaymentMessage(
  order: SelfServeOrderRow,
  address: string,
  timeoutMinutes: number,
): string {
  return [
    `訂單 ${order.id}`,
    `商品：台灣 eSIM × ${order.qty}`,
    `台幣等值：NT$ ${order.twdTotal}（單價 ${order.twdUnit}）`,
    `BitoPro 參考匯率：1 USDT ≈ ${order.usdtRate} TWD`,
    ``,
    `請轉帳（TRC20 USDT）：`,
    `金額（請剛好）：${order.usdtAmount} USDT`,
    `地址：`,
    address,
    ``,
    `請在 ${timeoutMinutes} 分鐘內完成轉帳。`,
    `系統會自動對帳並出貨；也可按「我已轉帳」立即檢查。`,
    `金額請剛好，不要多轉或少轉。`,
  ].join("\n");
}
