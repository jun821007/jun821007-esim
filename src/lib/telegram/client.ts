import { telegramBotToken } from "./config";

const API = "https://api.telegram.org";

export type TgChat = {
  id: number;
  type: string;
  title?: string;
  username?: string;
};

export type TgUser = {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  username?: string;
};

export type TgMessage = {
  message_id: number;
  chat: TgChat;
  from?: TgUser;
  text?: string;
  entities?: { type: string; offset: number; length: number }[];
  caption?: string;
};

export type TgCallbackQuery = {
  id: string;
  from: TgUser;
  message?: TgMessage;
  data?: string;
};

export type TgUpdate = {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
  my_chat_member?: {
    chat: TgChat;
    from: TgUser;
    new_chat_member: { status: string; user: TgUser };
  };
};

async function tgApi<T = unknown>(method: string, body?: Record<string, unknown>): Promise<T> {
  const token = telegramBotToken();
  if (!token) throw new Error("未設定 TELEGRAM_BOT_TOKEN");
  const res = await fetch(`${API}/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = (await res.json()) as { ok: boolean; description?: string; result?: T };
  if (!data.ok) throw new Error(data.description || `Telegram ${method} 失敗`);
  return data.result as T;
}

export async function tgGetMe(): Promise<{ id: number; username?: string }> {
  return tgApi("getMe");
}

export async function tgSendMessage(
  chatId: string | number,
  text: string,
  extra?: Record<string, unknown>,
): Promise<TgMessage> {
  return tgApi("sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...extra,
  });
}

export async function tgAnswerCallback(callbackQueryId: string, text?: string): Promise<void> {
  await tgApi("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    text: text || undefined,
    show_alert: Boolean(text && text.length > 40),
  });
}

export async function tgSetWebhook(url: string, secret?: string | null): Promise<void> {
  await tgApi("setWebhook", {
    url,
    secret_token: secret || undefined,
    allowed_updates: ["message", "callback_query", "my_chat_member"],
    drop_pending_updates: false,
  });
}

export async function tgDeleteWebhook(): Promise<void> {
  await tgApi("deleteWebhook", { drop_pending_updates: false });
}
