export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { startMailWatcher } = await import("./lib/mailImport/watcher");
  startMailWatcher();

  try {
    const { startSelfServeWatcher } = await import("./lib/selfServe/watcher");
    startSelfServeWatcher();
  } catch (err) {
    console.error("[selfserve] watcher 啟動失敗:", err);
  }

  // Telegram webhook：有 token 且 APP_URL 時自動掛上（也可在後台手動按）
  try {
    const { telegramEnabled, appPublicOrigin, telegramWebhookSecret } = await import(
      "./lib/telegram/config"
    );
    if (telegramEnabled()) {
      const { tgSetWebhook } = await import("./lib/telegram/client");
      const url = `${appPublicOrigin()}/api/telegram/webhook`;
      await tgSetWebhook(url, telegramWebhookSecret());
      console.log("[telegram] webhook →", url);
    }
  } catch (err) {
    console.error("[telegram] 自動設定 webhook 失敗:", err);
  }
}
