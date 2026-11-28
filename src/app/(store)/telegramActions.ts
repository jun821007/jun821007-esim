"use server";

import { revalidatePath } from "next/cache";
import {
  deleteTelegramChat,
  listRecentSelfServeOrders,
  listTelegramChats,
  saveTelegramChatBinding,
  type SelfServeOrderRow,
  type TelegramChatRow,
} from "@/lib/db";
import {
  getSelfServeSettings,
  saveSelfServeSettings,
  type SelfServeSettings,
} from "@/lib/selfServe/settings";
import { getSession } from "@/lib/session";
import {
  appPublicOrigin,
  telegramAdminIds,
  telegramEnabled,
  telegramStoreLabel,
} from "@/lib/telegram/config";
import { tgDeleteWebhook, tgGetMe, tgSetWebhook } from "@/lib/telegram/client";

async function requireStoreSession() {
  const session = await getSession();
  if (!session.storeId) throw new Error("未登入");
  return session;
}

export async function loadTelegramPageData(): Promise<{
  enabled: boolean;
  chats: TelegramChatRow[];
  storeLabel: string;
  adminIds: string[];
  webhookUrl: string;
  botUsername: string | null;
  selfServe: SelfServeSettings;
  recentOrders: SelfServeOrderRow[];
}> {
  await requireStoreSession();
  let botUsername: string | null = null;
  if (telegramEnabled()) {
    try {
      botUsername = (await tgGetMe()).username || null;
    } catch {
      botUsername = null;
    }
  }
  return {
    enabled: telegramEnabled(),
    chats: listTelegramChats(),
    storeLabel: telegramStoreLabel(),
    adminIds: [...telegramAdminIds()],
    webhookUrl: `${appPublicOrigin()}/api/telegram/webhook`,
    botUsername,
    selfServe: getSelfServeSettings(),
    recentOrders: listRecentSelfServeOrders(20),
  };
}

export async function saveSelfServeSettingsAction(
  input: SelfServeSettings,
): Promise<{ ok: true; settings: SelfServeSettings } | { ok: false; error: string }> {
  await requireStoreSession();
  const addr = String(input.trc20Address || "").trim();
  if (input.enabled && !addr) {
    return { ok: false, error: "啟用自助前請先填 TRC20 收款地址" };
  }
  if (addr && !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr)) {
    return { ok: false, error: "TRC20 地址格式不正確" };
  }
  const settings = saveSelfServeSettings({
    enabled: Boolean(input.enabled),
    trc20Address: addr,
    twdUnit: Number(input.twdUnit) || 650,
    timeoutMinutes: Number(input.timeoutMinutes) || 60,
    markupPercent: Number(input.markupPercent) || 0,
  });
  revalidatePath("/telegram");
  return { ok: true, settings };
}

export async function saveTelegramBindingAction(input: {
  chatId: string;
  customerName: string;
  enabled: boolean;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireStoreSession();
  const chatId = input.chatId.trim();
  if (!chatId) return { ok: false, error: "缺少 chat id" };
  saveTelegramChatBinding(chatId, input.customerName.trim() || null, input.enabled);
  revalidatePath("/telegram");
  return { ok: true };
}

export async function deleteTelegramBindingAction(
  chatId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireStoreSession();
  if (!chatId.trim()) return { ok: false, error: "缺少 chat id" };
  deleteTelegramChat(chatId.trim());
  revalidatePath("/telegram");
  return { ok: true };
}

export async function registerTelegramWebhookAction(): Promise<
  { ok: true; url: string } | { ok: false; error: string }
> {
  await requireStoreSession();
  if (!telegramEnabled()) return { ok: false, error: "尚未設定 TELEGRAM_BOT_TOKEN" };
  const url = `${appPublicOrigin()}/api/telegram/webhook`;
  try {
    await tgSetWebhook(url, process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || null);
    return { ok: true, url };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function clearTelegramWebhookAction(): Promise<
  { ok: true } | { ok: false; error: string }
> {
  await requireStoreSession();
  try {
    await tgDeleteWebhook();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
