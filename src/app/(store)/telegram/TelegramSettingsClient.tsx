"use client";

import { useState, useTransition } from "react";
import type { TelegramChatRow } from "@/lib/db";
import {
  clearTelegramWebhookAction,
  deleteTelegramBindingAction,
  registerTelegramWebhookAction,
  saveTelegramBindingAction,
} from "../telegramActions";

type Props = {
  enabled: boolean;
  chats: TelegramChatRow[];
  storeLabel: string;
  adminIds: string[];
  webhookUrl: string;
  botUsername: string | null;
};

export default function TelegramSettingsClient({
  enabled,
  chats: initialChats,
  storeLabel,
  adminIds,
  webhookUrl,
  botUsername,
}: Props) {
  const [chats, setChats] = useState(initialChats);
  const [drafts, setDrafts] = useState<Record<string, { customerName: string; enabled: boolean }>>(
    () =>
      Object.fromEntries(
        initialChats.map((c) => [c.chatId, { customerName: c.customerName || "", enabled: c.enabled === 1 }]),
      ),
  );
  const [manualChatId, setManualChatId] = useState("");
  const [manualName, setManualName] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, startTransition] = useTransition();

  const refreshLocal = (next: TelegramChatRow[]) => {
    setChats(next);
    setDrafts(
      Object.fromEntries(
        next.map((c) => [
          c.chatId,
          {
            customerName: drafts[c.chatId]?.customerName ?? c.customerName ?? "",
            enabled: drafts[c.chatId]?.enabled ?? c.enabled === 1,
          },
        ]),
      ),
    );
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-medium text-zinc-800">狀態</h2>
        <p className="mt-2 text-xs text-zinc-600">
          Bot：{botUsername ? `@${botUsername}` : enabled ? "（讀取中或 token 無效）" : "未設定"}
        </p>
        <p className="mt-1 text-xs text-zinc-600">出貨店家：{storeLabel}</p>
        <p className="mt-1 text-xs text-zinc-600">
          管理員 user id：{adminIds.length ? adminIds.join("、") : "尚未設定 TELEGRAM_ADMIN_IDS"}
        </p>
        <p className="mt-1 break-all text-[11px] text-zinc-400">Webhook：{webhookUrl}</p>
        {!enabled && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            請在 Railway 設定 <code>TELEGRAM_BOT_TOKEN</code>、<code>TELEGRAM_ADMIN_IDS</code>（你的
            Telegram 數字 id，可逗號多個），並確認 <code>APP_URL</code> 是正式網址。
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending || !enabled}
            onClick={() =>
              startTransition(async () => {
                const r = await registerTelegramWebhookAction();
                setNotice(r.ok ? `Webhook 已設定：${r.url}` : `設定失敗：${r.error}`);
              })
            }
            className="rounded-full bg-zinc-900 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
          >
            註冊／更新 Webhook
          </button>
          <button
            type="button"
            disabled={pending || !enabled}
            onClick={() =>
              startTransition(async () => {
                const r = await clearTelegramWebhookAction();
                setNotice(r.ok ? "已清除 Webhook" : `清除失敗：${r.error}`);
              })
            }
            className="rounded-full border border-zinc-300 bg-white px-4 py-2 text-xs font-medium text-zinc-700 disabled:opacity-50"
          >
            清除 Webhook
          </button>
        </div>
        {notice && <p className="mt-2 text-xs text-emerald-700">{notice}</p>}
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-medium text-zinc-800">怎麼用</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-zinc-600">
          <li>BotFather 建立 bot，把 token 填進 Railway。</li>
          <li>私訊 bot 任意一句，再把 bot 拉進客人群（建議關閉隱私模式，或一律 @bot）。</li>
          <li>進群後這裡會出現群組；填「客戶名稱」並儲存（POS 掛帳用這個名字）。</li>
          <li>你在群裡打 <code>@bot 台灣 1</code> 或 <code>/tw 1</code> → 按「確認出貨」。</li>
        </ol>
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-medium text-zinc-800">手動新增群組</h2>
        <p className="mt-1 text-[11px] text-zinc-400">若列表沒出現，可把群組 chat id（通常是負數）貼上來。</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            value={manualChatId}
            onChange={(e) => setManualChatId(e.target.value)}
            placeholder="chat id，例如 -100123…"
            className="min-w-[10rem] flex-1 rounded-lg border border-zinc-200 px-3 py-2 text-sm"
          />
          <input
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
            placeholder="客戶名稱"
            className="min-w-[8rem] flex-1 rounded-lg border border-zinc-200 px-3 py-2 text-sm"
          />
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const r = await saveTelegramBindingAction({
                  chatId: manualChatId,
                  customerName: manualName,
                  enabled: true,
                });
                if (!r.ok) {
                  setNotice(r.error);
                  return;
                }
                setNotice("已新增／更新");
                setManualChatId("");
                setManualName("");
                const row: TelegramChatRow = {
                  chatId: manualChatId.trim(),
                  title: null,
                  customerName: manualName.trim() || null,
                  enabled: 1,
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                };
                const others = chats.filter((c) => c.chatId !== row.chatId);
                refreshLocal([row, ...others]);
              })
            }
            className="rounded-full bg-zinc-900 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
          >
            儲存
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-medium text-zinc-800">群組綁定</h2>
        {chats.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-400">還沒有群組。把 bot 拉進群後重新整理這頁。</p>
        ) : (
          <ul className="mt-3 divide-y divide-zinc-100">
            {chats.map((c) => {
              const d = drafts[c.chatId] || { customerName: c.customerName || "", enabled: c.enabled === 1 };
              return (
                <li key={c.chatId} className="space-y-2 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-zinc-900">{c.title || "（無群名）"}</div>
                      <div className="text-[11px] text-zinc-400">{c.chatId}</div>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-zinc-600">
                      <input
                        type="checkbox"
                        checked={d.enabled}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [c.chatId]: { ...d, enabled: e.target.checked },
                          }))
                        }
                      />
                      啟用
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={d.customerName}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [c.chatId]: { ...d, customerName: e.target.value },
                        }))
                      }
                      placeholder="客戶名稱（POS 掛帳用）"
                      className="min-w-[10rem] flex-1 rounded-lg border border-zinc-200 px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          const r = await saveTelegramBindingAction({
                            chatId: c.chatId,
                            customerName: d.customerName,
                            enabled: d.enabled,
                          });
                          setNotice(r.ok ? `已儲存 ${c.chatId}` : r.error);
                        })
                      }
                      className="rounded-full bg-zinc-900 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
                    >
                      儲存
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          if (!window.confirm(`刪除群組綁定 ${c.chatId}？`)) return;
                          const r = await deleteTelegramBindingAction(c.chatId);
                          if (!r.ok) {
                            setNotice(r.error);
                            return;
                          }
                          refreshLocal(chats.filter((x) => x.chatId !== c.chatId));
                          setNotice("已刪除");
                        })
                      }
                      className="rounded-full border border-rose-300 px-4 py-2 text-xs font-medium text-rose-600 disabled:opacity-50"
                    >
                      刪除
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
