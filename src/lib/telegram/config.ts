import { findStoreById, listStores } from "@/lib/db";

export function telegramBotToken(): string | null {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
}

export function telegramWebhookSecret(): string | null {
  return process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || null;
}

/** 只有這些 Telegram user id 能在群裡下單（逗號分隔） */
export function telegramAdminIds(): Set<string> {
  const raw = process.env.TELEGRAM_ADMIN_IDS?.trim() || "";
  return new Set(
    raw
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

export function isTelegramAdmin(userId: string | number | undefined | null): boolean {
  if (userId == null) return false;
  const admins = telegramAdminIds();
  if (admins.size === 0) return false;
  return admins.has(String(userId));
}

/** 有 bot token 即可收 webhook（自助私訊不需 admin；群組出貨仍要 TELEGRAM_ADMIN_IDS） */
export function telegramEnabled(): boolean {
  return Boolean(telegramBotToken());
}

/** 出貨用的店家：跟 POS 同一間，否則取第一間 */
export function telegramStoreId(): number {
  const slug = (process.env.POS_STORE_SLUG || process.env.TELEGRAM_STORE_SLUG || "a01").trim();
  const stores = listStores();
  const hit = stores.find((s) => s.slug === slug || s.name.trim() === slug);
  if (hit) return hit.id;
  return stores[0]?.id ?? 1;
}

export function appPublicOrigin(): string {
  const fromEnv = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (fromEnv) return fromEnv;
  return "https://jun821007-esim-production.up.railway.app";
}

export function telegramStoreLabel(): string {
  const store = findStoreById(telegramStoreId());
  return store ? `${store.name}（${store.slug}）` : String(telegramStoreId());
}
