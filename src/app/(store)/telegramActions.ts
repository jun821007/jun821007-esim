"use server";

import { revalidatePath } from "next/cache";
import {
  deleteTelegramChat,
  listTelegramChats,
  saveTelegramChatBinding,
  type TelegramChatRow,
} from "@/lib/db";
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
  };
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
  if (!telegramEnabled()) return { ok: false, error: "尚未設定 TELEGRAM_BOT_TOKEN / TELEGRAM_ADMIN_IDS" };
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
