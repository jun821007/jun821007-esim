import {
  findEsimsByIds,
  listUnusedTaiwan,
  setEsimPosOrderId,
  setEsimSellPrices,
  updateManyWithCustomer,
} from "@/lib/db";
import { isPosStore, sendShipmentToPos } from "@/lib/pos";
import { signShareUrl } from "@/lib/share";
import { isFreshCard, queryHk3 } from "@/lib/hk3/query";
import { appPublicOrigin } from "./config";

export type ShipTaiwanResult =
  | { ok: true; ids: number[]; shareUrl: string; posOrderId: string | null; posError: string | null }
  | { ok: false; error: string };

async function filterFreshTaiwan(cards: { id: number; phoneNo: string | null; iccid: string | null }[]) {
  const kept: number[] = [];
  const blocked: string[] = [];
  for (const c of cards) {
    if (!c.phoneNo && !c.iccid) {
      kept.push(c.id);
      continue;
    }
    try {
      const status = c.phoneNo
        ? await queryHk3({ phone: c.phoneNo })
        : await queryHk3({ iccid: c.iccid as string });
      if (!status) {
        blocked.push(`#${c.id} 查不到開通狀態`);
        continue;
      }
      if (!isFreshCard(status)) {
        blocked.push(`#${c.id} 已開通（${status.phone || c.phoneNo || ""}）`);
        continue;
      }
      kept.push(c.id);
    } catch {
      blocked.push(`#${c.id} 開通查詢失敗`);
    }
  }
  return { kept, blocked };
}

/** 從庫存抽台灣卡出貨給指定客戶，並盡力掛帳 POS */
export async function shipTaiwanFromStock(opts: {
  storeId: number;
  customerName: string;
  qty: number;
  person?: string;
  payMethod?: "credit" | "usdt" | "cash";
  /** 寫回每張卡的 sellPrice（台幣單價），可選 */
  sellPriceTwd?: number;
}): Promise<ShipTaiwanResult> {
  const qty = Math.max(1, Math.min(20, Math.floor(opts.qty)));
  const pool = listUnusedTaiwan(opts.storeId, qty + 10);
  if (pool.length === 0) return { ok: false, error: "台灣卡庫存為 0" };

  const { kept, blocked } = await filterFreshTaiwan(pool);
  if (kept.length < qty) {
    const extra = blocked.length ? `\n略過：${blocked.slice(0, 5).join("、")}` : "";
    return {
      ok: false,
      error: `可用台灣卡不足（需要 ${qty}，可用 ${kept.length}）${extra}`,
    };
  }

  const ids = kept.slice(0, qty);
  updateManyWithCustomer(ids, "CUSTOMER", opts.customerName.trim(), opts.storeId);
  if (opts.sellPriceTwd != null && Number.isFinite(opts.sellPriceTwd)) {
    setEsimSellPrices(ids, opts.sellPriceTwd, opts.storeId);
  }
  const rows = findEsimsByIds(ids, opts.storeId);
  const shareUrl = signShareUrl(ids, appPublicOrigin());

  let posOrderId: string | null = null;
  let posError: string | null = null;
  if (isPosStore(opts.storeId)) {
    try {
      const r = await sendShipmentToPos(rows, opts.customerName.trim(), {
        person: opts.person,
        payMethod: opts.payMethod,
      });
      posOrderId = r.orderId;
      setEsimPosOrderId(ids, r.orderId);
    } catch (err) {
      posError = err instanceof Error ? err.message : String(err);
    }
  }

  return { ok: true, ids, shareUrl, posOrderId, posError };
}
