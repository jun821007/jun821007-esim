import {
  findSelfServeOrder,
  isSelfServeTxUsed,
  markSelfServePaid,
  markSelfServeShipping,
  updateSelfServeOrder,
} from "@/lib/db";
import { findMatchingIncoming, listIncomingUsdt } from "@/lib/tron/usdt";
import { shipTaiwanFromStock } from "@/lib/telegram/shipTaiwan";
import { tgSendMessage } from "@/lib/telegram/client";
import { getSelfServeSettings, SELF_SERVE_CUSTOMER, SELF_SERVE_PERSON } from "./settings";

const LOG = "[selfserve]";

export type CheckPayResult =
  | { ok: true; matched: true; txId: string }
  | { ok: true; matched: false }
  | { ok: false; error: string };

/** 對單筆訂單查鏈；對到就標 paid */
export async function checkOrderPayment(orderId: string): Promise<CheckPayResult> {
  const order = findSelfServeOrder(orderId);
  if (!order) return { ok: false, error: "找不到訂單" };
  if (order.status === "shipped" || order.status === "shipping" || order.status === "paid") {
    return { ok: true, matched: true, txId: order.txId || "" };
  }
  if (order.status !== "pending_payment") {
    return { ok: false, error: `訂單狀態為 ${order.status}` };
  }

  const settings = getSelfServeSettings();
  if (!settings.trc20Address) return { ok: false, error: "未設定收款地址" };

  const createdMs = Date.parse(order.createdAt.includes("T") ? order.createdAt : `${order.createdAt.replace(" ", "T")}Z`);
  const minTs = Number.isFinite(createdMs) ? createdMs - 60_000 : Date.now() - 2 * 60 * 60_000;

  let incoming;
  try {
    incoming = await listIncomingUsdt(settings.trc20Address, {
      limit: 80,
      minTimestampMs: minTs,
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "鏈上查詢失敗" };
  }

  const hit = findMatchingIncoming(incoming, order.usdtAmount, isSelfServeTxUsed);
  if (!hit) return { ok: true, matched: false };

  if (!markSelfServePaid(orderId, hit.txId)) {
    return { ok: true, matched: true, txId: hit.txId };
  }
  return { ok: true, matched: true, txId: hit.txId };
}

/** 已 paid 的訂單：出貨並私訊客人 */
export async function fulfillPaidOrder(orderId: string): Promise<void> {
  const order = findSelfServeOrder(orderId);
  if (!order) return;
  if (order.status === "shipped") return;
  if (order.status !== "paid" && order.status !== "shipping") {
    return;
  }
  if (order.status === "paid" && !markSelfServeShipping(orderId)) {
    return;
  }

  try {
    await tgSendMessage(order.chatId, `已確認收款（${order.usdtAmount} USDT），正在出貨…`).catch(() => {});

    const result = await shipTaiwanFromStock({
      storeId: order.storeId,
      customerName: SELF_SERVE_CUSTOMER,
      qty: order.qty,
      person: SELF_SERVE_PERSON,
      payMethod: "usdt",
      sellPriceTwd: order.twdUnit,
    });

    if (!result.ok) {
      updateSelfServeOrder(orderId, {
        status: "failed",
        error: result.error,
      });
      await tgSendMessage(
        order.chatId,
        `已收到款，但出貨失敗：${result.error}\n請稍後私訊客服，訂單 ${order.id}`,
      ).catch(() => {});
      console.error(LOG, "出貨失敗", orderId, result.error);
      return;
    }

    updateSelfServeOrder(orderId, {
      status: "shipped",
      esimIds: result.ids.join(","),
      shareUrl: result.shareUrl,
      posOrderId: result.posOrderId,
      error: result.posError,
      shippedAt: new Date().toISOString().replace("T", " ").replace(/\.\d{3}Z$/, ""),
    });

    let text = [
      `出貨完成：台灣 eSIM × ${result.ids.length}`,
      `訂單：${order.id}`,
      `連結：`,
      result.shareUrl,
    ].join("\n");
    if (result.posOrderId) text += `\nPOS：${result.posOrderId}（自助客戶／已收款）`;
    if (result.posError) text += `\n（POS 掛帳異常：${result.posError}，卡已出貨）`;

    await tgSendMessage(order.chatId, text);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    updateSelfServeOrder(orderId, { status: "failed", error: msg });
    console.error(LOG, "fulfill 例外", orderId, err);
    await tgSendMessage(order.chatId, `出貨處理異常，訂單 ${order.id}，請私訊客服。`).catch(() => {});
  }
}

export async function checkAndFulfill(orderId: string): Promise<CheckPayResult> {
  const checked = await checkOrderPayment(orderId);
  if (!checked.ok) return checked;
  if (checked.matched) {
    await fulfillPaidOrder(orderId);
  }
  return checked;
}
