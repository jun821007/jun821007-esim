import { NextResponse } from "next/server";
import { telegramBotToken, telegramWebhookSecret } from "@/lib/telegram/config";
import { handleTelegramUpdate } from "@/lib/telegram/handler";
import type { TgUpdate } from "@/lib/telegram/client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!telegramBotToken()) {
    return NextResponse.json({ ok: false, error: "bot not configured" }, { status: 503 });
  }

  const secret = telegramWebhookSecret();
  if (secret) {
    const header = request.headers.get("x-telegram-bot-api-secret-token");
    if (header !== secret) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }
  }

  let update: TgUpdate;
  try {
    update = (await request.json()) as TgUpdate;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  // 先回 200，避免 Telegram 重送；處理錯誤只記 log
  void handleTelegramUpdate(update);
  return NextResponse.json({ ok: true });
}
