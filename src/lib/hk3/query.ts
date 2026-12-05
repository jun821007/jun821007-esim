/** 供應商查詢頁（官網 index 表單 action 仍指向此支） */
const QUERY_URL = "http://3hk.wholesalesim.com:18080/3hknumber2.php";
const QUERY_TIMEOUT_MS = 25_000;
const QUERY_RETRIES = 3;

export type Hk3Status = {
  iccid: string;
  phone: string;
  status: string;
  activatedAt: string;
  planName: string | null;
};

function field(html: string, label: string): string {
  const m = html.match(new RegExp(`<b>${label}[^<]*</b>([^<]*)`));
  return m ? m[1].trim() : "";
}

function parseHk3Html(html: string): Hk3Status | null {
  const iccid = field(html, "卡片ICCID號碼");
  if (!iccid) return null;

  const offers = [...html.matchAll(/OfferName:\s*([^<]+)/g)].map((m) => m[1].trim());
  return {
    iccid,
    phone: field(html, "卡片電話號碼:"),
    status: field(html, "卡片狀態"),
    activatedAt: field(html, "卡片電話號碼激活時間"),
    planName: offers.find((o) => /\d+\s*Days?/i.test(o)) ?? null,
  };
}

async function queryHk3Once(by: { phone: string } | { iccid: string }): Promise<Hk3Status | null> {
  const body = new URLSearchParams({
    iccid: "iccid" in by ? by.iccid : "",
    "3hknum": "phone" in by ? by.phone : "",
  });
  const res = await fetch(QUERY_URL, {
    method: "POST",
    body,
    signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`3HK 查詢網站回應 ${res.status}`);
  return parseHk3Html(await res.text());
}

/** 回傳 null 代表查無此卡（號碼錯誤）；網路或網站錯誤會丟例外 */
export async function queryHk3(by: { phone: string } | { iccid: string }): Promise<Hk3Status | null> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= QUERY_RETRIES; attempt++) {
    try {
      return await queryHk3Once(by);
    } catch (err) {
      lastErr = err;
      if (attempt < QUERY_RETRIES) {
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export function isFreshCard(s: Hk3Status): boolean {
  return s.status.toUpperCase() === "PREACTIVE" && !s.activatedAt;
}
