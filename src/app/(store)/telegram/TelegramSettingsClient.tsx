"use client";

import { useState, useTransition } from "react";
import type { SelfServeOrderRow, TelegramChatRow } from "@/lib/db";
import type { SelfServeSettings } from "@/lib/selfServe/settings";
import {
  clearTelegramWebhookAction,
  deleteTelegramBindingAction,
  registerTelegramWebhookAction,
  saveSelfServeSettingsAction,
  saveTelegramBindingAction,
} from "../telegramActions";

type Props = {
  enabled: boolean;
  chats: TelegramChatRow[];
  storeLabel: string;
  adminIds: string[];
  webhookUrl: string;
  botUsername: string | null;
  selfServe: SelfServeSettings;
  recentOrders: SelfServeOrderRow[];
};

export default function TelegramSettingsClient({
  enabled,
  chats: initialChats,
  storeLabel,
  adminIds,
  webhookUrl,
  botUsername,
  selfServe: initialSelfServe,
  recentOrders,
}: Props) {
  const [chats, setChats] = useState(initialChats);
  const [drafts, setDrafts] = useState<Record<string, { customerName: string; enabled: boolean }>>(
    () =>
      Object.fromEntries(
        initialChats.map((c) => [c.chatId, { customerName: c.customerName || "", enabled: c.enabled === 1 }]),
      ),
  );
  const [ss, setSs] = useState(initialSelfServe);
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
          群組管理員 id：{adminIds.length ? adminIds.join("、") : "未設（不影響私訊自助）"}
        </p>
        <p className="mt-1 break-all text-[11px] text-zinc-400">Webhook：{webhookUrl}</p>
        {!enabled && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            請在 Railway 設定 <code>TELEGRAM_BOT_TOKEN</code>，並確認 <code>APP_URL</code>。群組出貨才需要{" "}
            <code>TELEGRAM_ADMIN_IDS</code>。可選 <code>TRONGRID_API_KEY</code> 提高鏈上查詢額度。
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

      <section className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 shadow-sm">
        <h2 className="text-sm font-medium text-zinc-800">半夜自助（私訊收 U）</h2>
        <p className="mt-1 text-[11px] text-zinc-500">
          客人私訊 bot → BitoPro 換算 USDT → TRC20 到帳自動出貨 → POS「自助客戶／已收款」
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-xs text-zinc-700 sm:col-span-2">
            <input
              type="checkbox"
              checked={ss.enabled}
              onChange={(e) => setSs((p) => ({ ...p, enabled: e.target.checked }))}
            />
            啟用自助下單
          </label>
          <label className="text-xs text-zinc-600 sm:col-span-2">
            TRC20 收款地址
            <input
              value={ss.trc20Address}
              onChange={(e) => setSs((p) => ({ ...p, trc20Address: e.target.value.trim() }))}
              placeholder="T..."
              className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-sm"
            />
          </label>
          <label className="text-xs text-zinc-600">
            台幣單價
            <input
              type="number"
              min={1}
              value={ss.twdUnit}
              onChange={(e) => setSs((p) => ({ ...p, twdUnit: Number(e.target.value) || 650 }))}
              className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs text-zinc-600">
            付款時限（分）
            <input
              type="number"
              min={10}
              max={240}
              value={ss.timeoutMinutes}
              onChange={(e) => setSs((p) => ({ ...p, timeoutMinutes: Number(e.target.value) || 60 }))}
              className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs text-zinc-600 sm:col-span-2">
            匯率加價 %（可 0）
            <input
              type="number"
              min={0}
              max={20}
              step={0.1}
              value={ss.markupPercent}
              onChange={(e) => setSs((p) => ({ ...p, markupPercent: Number(e.target.value) || 0 }))}
              className="mt-1 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
            />
          </label>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const r = await saveSelfServeSettingsAction(ss);
              if (!r.ok) {
                setNotice(r.error);
                return;
              }
              setSs(r.settings);
              setNotice("自助設定已儲存");
            })
          }
          className="mt-3 rounded-full bg-zinc-900 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
        >
          儲存自助設定
        </button>

        <h3 className="mt-5 text-xs font-medium text-zinc-700">最近自助訂單</h3>
        {recentOrders.length === 0 ? (
          <p className="mt-2 text-xs text-zinc-400">尚無訂單</p>
        ) : (
          <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto text-[11px] text-zinc-600">
            {recentOrders.map((o) => (
              <li key={o.id} className="rounded-lg border border-zinc-100 bg-white px-2 py-1.5">
                <div className="flex flex-wrap justify-between gap-1">
                  <span className="font-mono">{o.id}</span>
                  <span>{o.status}</span>
                </div>
                <div>
                  ×{o.qty}　{o.usdtAmount} USDT　NT${o.twdTotal}
                  {o.txId ? `　tx:${o.txId.slice(0, 10)}…` : ""}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-medium text-zinc-800">怎麼用</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-zinc-600">
          <li>BotFather 建立 bot，token 填 Railway；註冊 webhook。</li>
          <li>
            <strong>自助：</strong>上面填 TRC20 地址、啟用；客人私訊 bot 按 /start 或「台灣 1」。
          </li>
          <li>
            <strong>群組（可選）：</strong>設 TELEGRAM_ADMIN_IDS，bot 進群綁客戶後 /tw 1。
          </li>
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
                const row: TelegramChatRow = {
                  chatId: manualChatId.trim(),
                  title: null,
                  customerName: manualName.trim() || null,
                  enabled: 1,
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                };
                setManualChatId("");
                setManualName("");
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
