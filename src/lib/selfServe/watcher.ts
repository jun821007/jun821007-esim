import { expireStaleSelfServeOrders, listPendingSelfServeOrders } from "@/lib/db";
import { tgSendMessage } from "@/lib/telegram/client";
import { checkAndFulfill } from "./fulfill";
import { getSelfServeSettings } from "./settings";

const LOG = "[selfserve-watcher]";
const INTERVAL_MS = 45_000;

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const settings = getSelfServeSettings();
    if (!settings.enabled || !settings.trc20Address) return;

    const expired = expireStaleSelfServeOrders();
    for (const o of expired) {
      await tgSendMessage(
        o.chatId,
        `訂單 ${o.id} 已逾時未付款，已取消。若要再買請重新下單。`,
      ).catch(() => {});
    }

    const pending = listPendingSelfServeOrders();
    for (const o of pending) {
      try {
        await checkAndFulfill(o.id);
      } catch (err) {
        console.error(LOG, "檢查失敗", o.id, err);
      }
    }
  } finally {
    running = false;
  }
}

export function startSelfServeWatcher(): void {
  if (timer) return;
  if (process.env.SKIP_DATABASE_INIT === "1") return;
  timer = setInterval(() => {
    void tick();
  }, INTERVAL_MS);
  // 啟動後稍晚跑一次
  setTimeout(() => void tick(), 8_000);
  console.log(LOG, "started, interval", INTERVAL_MS, "ms");
}
