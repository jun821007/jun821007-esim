"use client";

import { useState } from "react";
import type { EsimRow, ShareConsentSummary } from "@/lib/db";
import { pushShipmentToPos } from "../posActions";
import RevertButton, { type RevertResult } from "./RevertButton";

type HistoryGroupsProps = {
  history: EsimRow[];
  consentByEsimId: Record<number, ShareConsentSummary>;
  revertAction: (id: number) => Promise<RevertResult>;
  posEnabled?: boolean;
};

function statusLabel(status: string): string {
  switch (status) {
    case "UNUSED":
      return "未使用";
    case "CUSTOMER":
      return "已給客人";
    case "PEER":
      return "已給同行";
    case "VOID":
      return "作廢";
    default:
      return status;
  }
}

function formatTimestamp(value: string): string {
  if (!value) return "—";
  return value.replace("T", " ").replace(/\.\d+Z?$/, "");
}

function copyToClipboard(text: string): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => false);
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(ta);
  return Promise.resolve(ok);
}

async function signShareUrl(ids: number[]): Promise<string> {
  const res = await fetch(`/api/share/sign?ids=${encodeURIComponent(ids.join(","))}`);
  if (!res.ok) throw new Error("sign failed");
  const data = await res.json();
  return data.url ?? "";
}

export default function HistoryGroups({
  history,
  consentByEsimId,
  revertAction,
  posEnabled = false,
}: HistoryGroupsProps) {
  const list = Array.isArray(history) ? [...history] : [];
  list.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  const groups = list.reduce<Record<string, EsimRow[]>>((acc, esim) => {
    const key = esim.customerName?.trim() || "未填名稱";
    if (!acc[key]) acc[key] = [];
    acc[key].push(esim);
    return acc;
  }, {});

  const groupKeys = Object.keys(groups).sort((a, b) => {
    const aLatest = (groups[a] || [])
      .map((x) => x.updatedAt || "")
      .sort()
      .at(-1) || "";
    const bLatest = (groups[b] || [])
      .map((x) => x.updatedAt || "")
      .sort()
      .at(-1) || "";
    return bLatest.localeCompare(aLatest);
  });

  if (groupKeys.length === 0) {
    return (
      <div className="rounded-2xl border border-zinc-200 bg-white px-6 py-8 text-center text-xs text-zinc-400">
        暫時沒有任何歷史紀錄。
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {groupKeys.map((key) => {
        const items = Array.isArray(groups[key]) ? [...groups[key]] : [];
        items.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
        return (
          <GroupSection
            key={key}
            title={key}
            items={items}
            consentByEsimId={consentByEsimId}
            revertAction={revertAction}
            posEnabled={posEnabled}
          />
        );
      })}
    </div>
  );
}

function GroupSection({
  title,
  items,
  consentByEsimId,
  revertAction,
  posEnabled,
}: {
  title: string;
  items: EsimRow[];
  consentByEsimId: Record<number, ShareConsentSummary>;
  revertAction: (id: number) => Promise<RevertResult>;
  posEnabled: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [posSending, setPosSending] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [copySuccess, setCopySuccess] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const unsentToPos = posEnabled
    ? items.filter(
        (e) => (e.status === "CUSTOMER" || e.status === "PEER") && e.customerName && !e.posOrderId,
      )
    : [];

  const allSelected = items.length > 0 && selectedIds.size === items.length;

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(items.map((e) => e.id)));
  };

  const requireSelection = () => {
    if (selectedIds.size === 0) {
      window.alert("請先勾選要分享的卡");
      return false;
    }
    return true;
  };

  const selectedList = () => Array.from(selectedIds);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!requireSelection()) return;
    setShareBusy(true);
    try {
      const url = await signShareUrl(selectedList());
      if (!url) {
        window.alert("分享連結產生失敗，請再試一次");
        return;
      }
      const ok = await copyToClipboard(url);
      if (ok) {
        setCopySuccess(true);
        setTimeout(() => setCopySuccess(false), 2000);
      } else {
        window.alert("複製失敗，請手動複製：\n" + url);
      }
    } catch {
      window.alert("分享連結產生失敗，請再試一次");
    } finally {
      setShareBusy(false);
    }
  };

  const handleOpen = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!requireSelection()) return;
    setShareBusy(true);
    try {
      const url = await signShareUrl(selectedList());
      if (!url) {
        window.alert("分享連結產生失敗，請再試一次");
        return;
      }
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      window.alert("分享連結產生失敗，請再試一次");
    } finally {
      setShareBusy(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <div
        className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left"
        onClick={() => setOpen((o) => !o)}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-zinc-800">{title}</span>
          <span className="text-xs text-zinc-500">
            共 {items.length} 筆
            {selectedIds.size > 0 ? `・已勾 ${selectedIds.size}` : ""}
          </span>
          {open && (
            <button
              type="button"
              disabled={shareBusy}
              className="rounded-full bg-sky-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-sky-700 disabled:opacity-60"
              onClick={handleOpen}
            >
              開啟分享連結
            </button>
          )}
          {open && (
            <button
              type="button"
              disabled={shareBusy}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-60 ${
                copySuccess
                  ? "bg-emerald-600 text-white"
                  : "border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50"
              }`}
              onClick={handleCopy}
            >
              {copySuccess ? "✓ 已複製" : shareBusy ? "處理中…" : "複製連結"}
            </button>
          )}
          {unsentToPos.length > 0 && (
            <button
              type="button"
              disabled={posSending}
              className="rounded-full bg-orange-500 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-orange-600 disabled:opacity-60"
              onClick={async (e) => {
                e.stopPropagation();
                setPosSending(true);
                const r = await pushShipmentToPos(unsentToPos.map((x) => x.id));
                setPosSending(false);
                window.alert(r.ok ? `已掛帳到 POS ${r.sent} 張` : `POS 掛帳失敗：${r.error}`);
              }}
            >
              {posSending ? "送 POS 中…" : `未進 POS ${unsentToPos.length} 張・補送`}
            </button>
          )}
        </div>
        <span className="text-zinc-400">{open ? "▲" : "▼"}</span>
      </div>

      {open && (
        <div className="border-t border-zinc-100">
          <div className="max-h-[400px] overflow-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="sticky top-0 bg-zinc-50 text-[11px] uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      aria-label="全選"
                    />
                  </th>
                  <th className="px-3 py-2 font-medium">ID</th>
                  <th className="px-3 py-2 font-medium">方案</th>
                  <th className="px-3 py-2 font-medium">狀態</th>
                  <th className="px-3 py-2 font-medium">備註</th>
                  <th className="px-3 py-2 font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-[11px]">
                {items.map((esim) => (
                  <tr key={esim.id} className="align-top">
                    <td className="px-3 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(esim.id)}
                        onChange={() => toggleSelect(esim.id)}
                        aria-label={`選取 #${esim.id}`}
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-zinc-500">
                      #{esim.id}
                    </td>
                    <td className="px-3 py-3">
                      <div className="text-xs font-medium text-zinc-800">
                        {esim.country || "—"}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        {esim.planName || "—"}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-700">
                        {statusLabel(esim.status)}
                      </span>
                      <div className="mt-1 text-[10px] text-zinc-400">
                        completedAt: {formatTimestamp(esim.updatedAt)}
                      </div>
                      {esim.posOrderId && (
                        <div className="mt-1 text-[10px] text-emerald-600">
                          POS 掛帳: {esim.posOrderId}
                        </div>
                      )}
                      <div className="mt-1 text-[10px] text-zinc-400">
                        同意IP: {consentByEsimId[esim.id]?.ip || "—"}
                      </div>
                      <div className="text-[10px] text-zinc-400">
                        同意時間:{" "}
                        {consentByEsimId[esim.id]?.createdAt
                          ? formatTimestamp(consentByEsimId[esim.id].createdAt)
                          : "—"}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-[11px] text-zinc-600">
                      {esim.notes || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <RevertButton esimId={esim.id} posOrderId={esim.posOrderId} action={revertAction} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
