import { getSetting, setSetting } from "@/lib/db";

const KEY = "selfserve.config";

export type SelfServeSettings = {
  enabled: boolean;
  trc20Address: string;
  /** 單張台灣 eSIM 台幣售價 */
  twdUnit: number;
  /** 訂單有效分鐘數 */
  timeoutMinutes: number;
  /** 在 BitoPro 匯率上再加的百分比緩衝（例如 1 = 多收約 1%） */
  markupPercent: number;
};

const DEFAULTS: SelfServeSettings = {
  enabled: false,
  trc20Address: "",
  twdUnit: 650,
  timeoutMinutes: 60,
  markupPercent: 0,
};

export function getSelfServeSettings(): SelfServeSettings {
  try {
    const raw = getSetting(KEY);
    if (!raw) return { ...DEFAULTS };
    const v = JSON.parse(raw) as Partial<SelfServeSettings>;
    return {
      enabled: Boolean(v.enabled),
      trc20Address: String(v.trc20Address || "").trim(),
      twdUnit: Math.max(1, Number(v.twdUnit) || DEFAULTS.twdUnit),
      timeoutMinutes: Math.min(240, Math.max(10, Number(v.timeoutMinutes) || DEFAULTS.timeoutMinutes)),
      markupPercent: Math.max(0, Math.min(20, Number(v.markupPercent) || 0)),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSelfServeSettings(next: SelfServeSettings): SelfServeSettings {
  const cleaned: SelfServeSettings = {
    enabled: Boolean(next.enabled),
    trc20Address: String(next.trc20Address || "").trim(),
    twdUnit: Math.max(1, Number(next.twdUnit) || DEFAULTS.twdUnit),
    timeoutMinutes: Math.min(240, Math.max(10, Number(next.timeoutMinutes) || DEFAULTS.timeoutMinutes)),
    markupPercent: Math.max(0, Math.min(20, Number(next.markupPercent) || 0)),
  };
  setSetting(KEY, JSON.stringify(cleaned));
  return cleaned;
}

export const SELF_SERVE_CUSTOMER = "自助客戶";
export const SELF_SERVE_PERSON = "eSIM自助";
