import Link from "next/link";
import { loadTelegramPageData } from "../telegramActions";
import TelegramSettingsClient from "./TelegramSettingsClient";

export const dynamic = "force-dynamic";

export default async function TelegramSettingsPage() {
  const data = await loadTelegramPageData();

  return (
    <div className="min-h-screen bg-zinc-50 px-4 py-8 font-sans text-zinc-900">
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Telegram 出貨</h1>
            <p className="mt-1 text-sm text-zinc-500">
              把 bot 拉進客人群，在這裡綁客戶名稱。只有管理員可下單，第一版只出台灣，確認後出貨並掛 POS。
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-full border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:border-zinc-400"
          >
            回到庫存現貨
          </Link>
        </header>
        <TelegramSettingsClient {...data} />
      </div>
    </div>
  );
}
