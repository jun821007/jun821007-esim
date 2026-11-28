import crypto from "node:crypto";
import {
  createTelegramPending,
  deleteTelegramPending,
  findTelegramChat,
  findTelegramPending,
  upsertTelegramChat,
} from "@/lib/db";
import {
  tgAnswerCallback,
  tgGetMe,
  tgSendMessage,
  type TgCallbackQuery,
  type TgMessage,
  type TgUpdate,
} from "./client";
import { isTelegramAdmin, telegramStoreId } from "./config";
import { shipTaiwanFromStock } from "./shipTaiwan";

const LOG = "[telegram]";

let cachedBotUsername: string | null = null;

async function botUsername(): Promise<string> {
  if (cachedBotUsername) return cachedBotUsername;
  const me = await tgGetMe();
  cachedBotUsername = (me.username || "").toLowerCase();
  return cachedBotUsername;
}

function parseTaiwanOrder(text: string, botUser: string): { qty: number } | null {
  const cleaned = text
    .replace(new RegExp(`@${botUser}\\b`, "ig"), " ")
    .replace(/^\/(?:台灣|臺灣|tw)(?:@\w+)?/i, "台灣")
    .replace(/\s+/g, " ")
    .trim();
  const m = cleaned.match(/^(?:台灣|臺灣|tw)\b(?:\s*[xX×*]?\s*(\d+)|\s*(一張|二張|兩張|三張|四張|五張))?$/i);
  if (!m) return null;
  if (m[1]) return { qty: Math.max(1, Math.min(20, Number(m[1]) || 1)) };
  const map: Record<string, number> = { 一張: 1, 二張: 2, 兩張: 2, 三張: 3, 四張: 4, 五張: 5 };
  if (m[2]) return { qty: map[m[2]] || 1 };
  return { qty: 1 };
}

function messageMentionsBot(msg: TgMessage, botUser: string): boolean {
  if (!botUser || !msg.text) return false;
  if (msg.entities?.some((e) => e.type === "mention")) {
    const mentions = msg.entities.filter((e) => e.type === "mention");
    return mentions.some((e) => msg.text!.slice(e.offset, e.offset + e.length).toLowerCase() === `@${botUser}`);
  }
  return new RegExp(`@${botUser}\\b`, "i").test(msg.text);
}

async function handleGroupOrder(msg: TgMessage): Promise<void> {
  const chatId = String(msg.chat.id);
  const userId = String(msg.from?.id || "");
  const text = (msg.text || "").trim();
  if (!text || !msg.from) return;

  const botUser = await botUsername();
  const isCommand = text.startsWith("/台灣") || text.startsWith("/tw") || text.startsWith("/臺灣");
  if (!isCommand && !messageMentionsBot(msg, botUser)) return;

  const parsed = parseTaiwanOrder(text, botUser);
  if (!parsed) {
    if (isCommand || messageMentionsBot(msg, botUser)) {
      await tgSendMessage(
        chatId,
        "第一版只支援台灣。格式：@bot 台灣 1　或　/tw 1",
        { reply_to_message_id: msg.message_id },
      );
    }
    return;
  }

  if (!isTelegramAdmin(userId)) {
    await tgSendMessage(chatId, "只有管理員可以在群裡下單。", {
      reply_to_message_id: msg.message_id,
    });
    return;
  }

  const binding = findTelegramChat(chatId);
  if (!binding) {
    upsertTelegramChat({ chatId, title: msg.chat.title || null });
  }
  const chat = findTelegramChat(chatId);
  if (!chat?.enabled) {
    await tgSendMessage(chatId, "這個群已停用 Telegram 出貨，請到 eSIM 後台開啟。", {
      reply_to_message_id: msg.message_id,
    });
    return;
  }
  const customer = chat.customerName?.trim();
  if (!customer) {
    await tgSendMessage(
      chatId,
      `這個群還沒設定客戶名稱。\n請到 eSIM 後台「Telegram 出貨」把群組 ${chatId} 綁到客戶。`,
      { reply_to_message_id: msg.message_id },
    );
    return;
  }

  const pendingId = crypto.randomBytes(8).toString("hex");
  createTelegramPending({
    id: pendingId,
    chatId,
    userId,
    qty: parsed.qty,
    customerName: customer,
    storeId: telegramStoreId(),
  });

  await tgSendMessage(
    chatId,
    `即將出貨：台灣 × ${parsed.qty}\n客戶（POS）：${customer}\n請按下方確認，或回覆取消。`,
    {
      reply_to_message_id: msg.message_id,
      reply_markup: {
        inline_keyboard: [
          [
            { text: "確認出貨", callback_data: `ship:${pendingId}` },
            { text: "取消", callback_data: `cancel:${pendingId}` },
          ],
        ],
      },
    },
  );
}

async function handleCallback(cb: TgCallbackQuery): Promise<void> {
  const data = cb.data || "";
  const chatId = cb.message?.chat?.id;
  if (!chatId) {
    await tgAnswerCallback(cb.id, "找不到群組");
    return;
  }
  const userId = String(cb.from.id);
  if (!isTelegramAdmin(userId)) {
    await tgAnswerCallback(cb.id, "只有管理員可以確認");
    return;
  }

  const [action, pendingId] = data.split(":");
  if (!pendingId || (action !== "ship" && action !== "cancel")) {
    await tgAnswerCallback(cb.id);
    return;
  }

  const pending = findTelegramPending(pendingId);
  if (!pending) {
    await tgAnswerCallback(cb.id, "這筆確認已過期或不存在");
    await tgSendMessage(chatId, "這筆確認已過期，請重新下單。");
    return;
  }
  if (String(pending.chatId) !== String(chatId)) {
    await tgAnswerCallback(cb.id, "群組不符");
    return;
  }

  if (action === "cancel") {
    deleteTelegramPending(pendingId);
    await tgAnswerCallback(cb.id, "已取消");
    await tgSendMessage(chatId, "已取消出貨。");
    return;
  }

  await tgAnswerCallback(cb.id, "出貨中…");
  deleteTelegramPending(pendingId);
  const result = await shipTaiwanFromStock({
    storeId: pending.storeId,
    customerName: pending.customerName,
    qty: pending.qty,
  });

  if (!result.ok) {
    await tgSendMessage(chatId, `出貨失敗：${result.error}`);
    return;
  }

  const idsText = result.ids.map((id) => `#${id}`).join("、");
  let text = `已出貨台灣 × ${result.ids.length}（${idsText}）\n客戶：${pending.customerName}\n連結：\n${result.shareUrl}`;
  if (result.posOrderId) text += `\nPOS：${result.posOrderId}`;
  if (result.posError) text += `\nPOS 掛帳失敗：${result.posError}（eSIM 已出貨，可到歷史流水補送）`;
  await tgSendMessage(chatId, text);
}

async function handleMembership(update: NonNullable<TgUpdate["my_chat_member"]>): Promise<void> {
  const status = update.new_chat_member.status;
  const chat = update.chat;
  if (chat.type !== "group" && chat.type !== "supergroup") return;
  const chatId = String(chat.id);
  if (status === "member" || status === "administrator") {
    upsertTelegramChat({ chatId, title: chat.title || null });
    if (isTelegramAdmin(update.from.id)) {
      await tgSendMessage(
        update.from.id,
        `已加入群組「${chat.title || chatId}」\nchat id：${chatId}\n請到 eSIM 後台「Telegram 出貨」設定客戶名稱。`,
      ).catch(() => {
        /* 用戶可能還沒跟 bot 私聊過 */
      });
    }
    await tgSendMessage(
      chatId,
      "eSIM 出貨 bot 已進群。請管理員到後台綁定這個群的客戶名稱後，再用 @bot 台灣 1 下單。",
    ).catch((err) => console.error(LOG, "進群通知失敗", err));
  }
}

export async function handleTelegramUpdate(update: TgUpdate): Promise<void> {
  try {
    if (update.my_chat_member) {
      await handleMembership(update.my_chat_member);
      return;
    }
    if (update.callback_query) {
      await handleCallback(update.callback_query);
      return;
    }
    if (update.message?.chat && (update.message.chat.type === "group" || update.message.chat.type === "supergroup")) {
      await handleGroupOrder(update.message);
    }
  } catch (err) {
    console.error(LOG, "處理更新失敗", err);
  }
}
