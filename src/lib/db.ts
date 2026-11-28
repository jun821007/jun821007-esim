import Database from "better-sqlite3";
import nodeFs from "node:fs";
import nodePath from "node:path";

export type EsimStatus = "UNUSED" | "CUSTOMER" | "PEER" | "VOID";
export type ShareConsentDecision = "agree" | "decline";
export type ShareConsentSummary = {
  ip: string | null;
  createdAt: string;
};

export type StoreRow = {
  id: number;
  name: string;
  slug: string;
  passwordHash: string;
  createdAt: string;
};

export type EsimRow = {
  id: number;
  storeId: number | null;
  country: string | null;
  planName: string | null;
  days: number | null;
  batchName: string | null;
  status: string; // keep as string for forward compatibility
  costPrice: number | null;
  sellPrice: number | null;
  customerName: string | null;
  customerContact: string | null;
  notes: string | null;
  qrPath: string | null;
  iccid: string | null;
  orderNo: string | null;
  phoneNo: string | null;
  posOrderId: string | null;
  createdAt: string;
  updatedAt: string;
};

const globalForDb = globalThis as unknown as {
  esimDb?: Database.Database;
};

const useInMemory =
  process.env.SKIP_DATABASE_INIT === "1" ||
  process.env.NEXT_PHASE === "phase-production-build";

const dbPath = useInMemory
  ? ":memory:"
  : process.env.DATABASE_PATH ||
    (process.env.DATABASE_URL?.startsWith("file:")
      ? process.env.DATABASE_URL.replace(/^file:/, "")
      : undefined) ||
    "dev.db";

const _resolvedDbPath =
  dbPath === ":memory:" ? ":memory:" : nodePath.resolve(dbPath);
if (dbPath !== ":memory:") {
  const _dbDir = nodePath.dirname(_resolvedDbPath);
  if (!nodeFs.existsSync(_dbDir)) {
    nodeFs.mkdirSync(_dbDir, { recursive: true });
  }
}

const db =
  globalForDb.esimDb ??
  new Database(_resolvedDbPath, {
    fileMustExist: false,
    timeout: useInMemory ? 0 : 5000,
  });

if (!globalForDb.esimDb) {
  globalForDb.esimDb = db;
}

db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS "Store" (
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL UNIQUE,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS "Esim" (
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "country" TEXT,
    "planName" TEXT,
    "days" INTEGER,
    "batchName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'UNUSED',
    "costPrice" REAL,
    "sellPrice" REAL,
    "customerName" TEXT,
    "customerContact" TEXT,
    "notes" TEXT,
    "qrPath" TEXT,
    "createdAt" TEXT NOT NULL DEFAULT (datetime('now')),
    "updatedAt" TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS "ShareConsentLog" (
    "id" INTEGER PRIMARY KEY AUTOINCREMENT,
    "idsText" TEXT NOT NULL,
    "sig" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS "AppSetting" (
    "key" TEXT PRIMARY KEY,
    "value" TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS "TelegramChat" (
    "chatId" TEXT PRIMARY KEY,
    "title" TEXT,
    "customerName" TEXT,
    "enabled" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TEXT NOT NULL DEFAULT (datetime('now')),
    "updatedAt" TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS "TelegramPending" (
    "id" TEXT PRIMARY KEY,
    "chatId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "customerName" TEXT NOT NULL,
    "storeId" INTEGER NOT NULL,
    "createdAt" TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

// Migration: add qrPath column if it does not exist yet
try {
  const info = db
    .prepare<unknown[], { name: string }>(
      `PRAGMA table_info("Esim")`,
    )
    .all();
  const hasQrPath = info.some((c) => c.name === "qrPath");
  if (!hasQrPath) {
    db.exec(`ALTER TABLE "Esim" ADD COLUMN "qrPath" TEXT;`);
  }
  const hasStoreId = info.some((c) => c.name === "storeId");
  if (!hasStoreId) {
    db.exec(`ALTER TABLE "Esim" ADD COLUMN "storeId" INTEGER REFERENCES "Store"("id");`);
  }
  if (!info.some((c) => c.name === "iccid")) {
    db.exec(`ALTER TABLE "Esim" ADD COLUMN "iccid" TEXT;`);
  }
  if (!info.some((c) => c.name === "orderNo")) {
    db.exec(`ALTER TABLE "Esim" ADD COLUMN "orderNo" TEXT;`);
  }
  if (!info.some((c) => c.name === "phoneNo")) {
    db.exec(`ALTER TABLE "Esim" ADD COLUMN "phoneNo" TEXT;`);
  }
  if (!info.some((c) => c.name === "posOrderId")) {
    db.exec(`ALTER TABLE "Esim" ADD COLUMN "posOrderId" TEXT;`);
  }
} catch {
  // ignore migration errors
}

export function listStores(): StoreRow[] {
  const stmt = db.prepare<unknown[], StoreRow>(
    `SELECT * FROM "Store" ORDER BY "id" ASC`,
  );
  return stmt.all();
}

export function createStore(data: {
  name: string;
  slug: string;
  passwordHash: string;
}): void {
  const stmt = db.prepare(
    `INSERT INTO "Store" ("name","slug","passwordHash","createdAt")
     VALUES (@name, @slug, @passwordHash, datetime('now'))`,
  );
  stmt.run(data);
}

export function findStoreBySlug(slug: string): StoreRow | undefined {
  const stmt = db.prepare<[string], StoreRow>(
    `SELECT * FROM "Store" WHERE "slug" = ?`,
  );
  return stmt.get(slug);
}

export function findStoreById(id: number): StoreRow | undefined {
  const stmt = db.prepare<[number], StoreRow>(
    `SELECT * FROM "Store" WHERE "id" = ?`,
  );
  return stmt.get(id);
}

export function updateStorePassword(storeId: number, passwordHash: string): void {
  const stmt = db.prepare(
    `UPDATE "Store" SET "passwordHash" = ? WHERE "id" = ?`,
  );
  stmt.run(passwordHash, storeId);
}

/** 刪除店家：先刪該店家的 eSIM 紀錄，再刪除店家帳號 */
export function deleteStore(storeId: number): void {
  db.exec("BEGIN TRANSACTION");
  try {
    db.prepare(`DELETE FROM "Esim" WHERE "storeId" = ?`).run(storeId);
    db.prepare(`DELETE FROM "Store" WHERE "id" = ?`).run(storeId);
    db.exec("COMMIT");
  } catch {
    db.exec("ROLLBACK");
    throw new Error("刪除店家失敗");
  }
}

export function listEsims(storeId: number): EsimRow[] {
  const stmt = db.prepare<unknown[], EsimRow>(
    `SELECT * FROM "Esim" WHERE ("storeId" = ? OR ("storeId" IS NULL AND ? = 1))
     ORDER BY status ASC, createdAt DESC`,
  );
  return stmt.all(storeId, storeId);
}

export function createEsimRow(data: {
  storeId: number | null;
  country: string | null;
  planName: string | null;
  days: number | null;
  batchName: string | null;
  costPrice: number | null;
  sellPrice: number | null;
  notes: string | null;
  qrPath: string | null;
  iccid?: string | null;
  orderNo?: string | null;
  phoneNo?: string | null;
}): void {
  const stmt = db.prepare(
    `INSERT INTO "Esim"
      ("storeId","country","planName","days","batchName","costPrice","sellPrice","notes","qrPath","iccid","orderNo","phoneNo","status","createdAt","updatedAt")
     VALUES (@storeId, @country, @planName, @days, @batchName, @costPrice, @sellPrice, @notes, @qrPath, @iccid, @orderNo, @phoneNo, 'UNUSED', datetime('now'), datetime('now'))`,
  );
  stmt.run({
    ...data,
    iccid: data.iccid ?? null,
    orderNo: data.orderNo ?? null,
    phoneNo: data.phoneNo ?? null,
  });
}

export function getSetting(key: string): string | null {
  const row = db
    .prepare<[string], { value: string }>(
      `SELECT "value" FROM "AppSetting" WHERE "key" = ?`,
    )
    .get(key);
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    `INSERT INTO "AppSetting" ("key","value") VALUES (?, ?)
     ON CONFLICT("key") DO UPDATE SET "value" = excluded."value"`,
  ).run(key, value);
}

export function setEsimPosOrderId(ids: number[], posOrderId: string | null): void {
  const stmt = db.prepare(`UPDATE "Esim" SET "posOrderId" = ? WHERE "id" = ?`);
  for (const id of ids) stmt.run(posOrderId, id);
}

export function esimExistsByIccid(iccid: string): boolean {
  const row = db
    .prepare<[string], { id: number }>(
      `SELECT "id" FROM "Esim" WHERE "iccid" = ? LIMIT 1`,
    )
    .get(iccid);
  return Boolean(row);
}

export function updateEsimRow(data: {
  id: number;
  storeId?: number;
  status: EsimStatus;
  customerName: string | null;
  customerContact: string | null;
  notes: string | null;
}): void {
  const where =
    data.storeId != null
      ? `WHERE "id" = @id AND "storeId" = @storeId`
      : `WHERE "id" = @id`;
  const stmt = db.prepare(
    `UPDATE "Esim"
      SET "status" = @status,
          "customerName" = @customerName,
          "customerContact" = @customerContact,
          "notes" = @notes,
          "updatedAt" = datetime('now')
      ${where}`,
  );
  stmt.run(data);
}

export function deleteEsimRow(id: number, storeId?: number): void {
  if (storeId != null) {
    const stmt = db.prepare(
      `DELETE FROM "Esim" WHERE "id" = ? AND "storeId" = ?`,
    );
    stmt.run(id, storeId);
  } else {
    const stmt = db.prepare(`DELETE FROM "Esim" WHERE "id" = ?`);
    stmt.run(id);
  }
}

/** 刪除已出貨且超過 30 天的紀錄（已給客人／已給同行／作廢），不刪庫存 */
export function deleteShippedEsims(): number {
  const stmt = db.prepare(
    `DELETE FROM "Esim"
     WHERE "status" IN ('CUSTOMER','PEER','VOID')
     AND (julianday('now') - julianday("updatedAt")) >= 30`,
  );
  const result = stmt.run();
  return result.changes;
}

export function updateManyStatus(
  ids: number[],
  status: EsimStatus,
  storeId?: number,
): void {
  if (!ids.length) return;
  const placeholders = ids.map(() => "?").join(",");
  const where =
    storeId != null
      ? `WHERE "id" IN (${placeholders}) AND "storeId" = ?`
      : `WHERE "id" IN (${placeholders})`;
  const stmt = db.prepare(
    `UPDATE "Esim" SET "status" = ?, "updatedAt" = datetime('now') ${where}`,
  );
  stmt.run(status, ...ids, ...(storeId != null ? [storeId] : []));
}

export function updateManyWithCustomer(
  ids: number[],
  status: EsimStatus,
  customerName: string | null,
  storeId?: number,
): void {
  if (!ids.length) return;
  const placeholders = ids.map(() => "?").join(",");
  const where =
    storeId != null
      ? `WHERE "id" IN (${placeholders}) AND "storeId" = ?`
      : `WHERE "id" IN (${placeholders})`;
  const stmt = db.prepare(
    `UPDATE "Esim"
     SET "status" = ?, "customerName" = ?, "updatedAt" = datetime('now')
     ${where}`,
  );
  stmt.run(status, customerName ?? null, ...ids, ...(storeId != null ? [storeId] : []));
}

export function findEsimsByIds(ids: number[], storeId?: number): EsimRow[] {
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  const where =
    storeId != null
      ? `WHERE "id" IN (${placeholders}) AND ("storeId" = ? OR ("storeId" IS NULL AND ? = 1))`
      : `WHERE "id" IN (${placeholders})`;
  const stmt = db.prepare<unknown[], EsimRow>(
    `SELECT * FROM "Esim" ${where}`,
  );
  return stmt.all(
    ...ids,
    ...(storeId != null ? [storeId, storeId] : []),
  ) as EsimRow[];
}

export function createShareConsentLog(data: {
  idsText: string;
  sig: string;
  decision: ShareConsentDecision;
  policyVersion: string;
  ip: string | null;
  userAgent: string | null;
}): void {
  const stmt = db.prepare(
    `INSERT INTO "ShareConsentLog"
      ("idsText","sig","decision","policyVersion","ip","userAgent","createdAt")
     VALUES (@idsText, @sig, @decision, @policyVersion, @ip, @userAgent, datetime('now'))`,
  );
  stmt.run(data);
}

export function getLatestAgreedConsentByEsimIds(
  ids: number[],
): Record<number, ShareConsentSummary> {
  if (!ids.length) return {};

  const targetSet = new Set(ids);
  const result: Record<number, ShareConsentSummary> = {};
  const rows = db
    .prepare<
      unknown[],
      { idsText: string; ip: string | null; createdAt: string }
    >(
      `SELECT "idsText", "ip", "createdAt"
       FROM "ShareConsentLog"
       WHERE "decision" = 'agree'
       ORDER BY datetime("createdAt") DESC, "id" DESC`,
    )
    .all();

  for (const row of rows) {
    const rowIds = row.idsText
      .split(",")
      .map((v) => Number(v.trim()))
      .filter((v) => !Number.isNaN(v) && v > 0);

    for (const id of rowIds) {
      if (targetSet.has(id) && !result[id]) {
        result[id] = {
          ip: row.ip,
          createdAt: row.createdAt,
        };
      }
    }

    if (Object.keys(result).length >= targetSet.size) {
      break;
    }
  }

  return result;
}

export type TelegramChatRow = {
  chatId: string;
  title: string | null;
  customerName: string | null;
  enabled: number;
  createdAt: string;
  updatedAt: string;
};

export type TelegramPendingRow = {
  id: string;
  chatId: string;
  userId: string;
  qty: number;
  customerName: string;
  storeId: number;
  createdAt: string;
};

export function upsertTelegramChat(data: {
  chatId: string;
  title?: string | null;
  customerName?: string | null;
  enabled?: boolean;
}): void {
  const existing = findTelegramChat(data.chatId);
  if (!existing) {
    db.prepare(
      `INSERT INTO "TelegramChat" ("chatId","title","customerName","enabled","createdAt","updatedAt")
       VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))`,
    ).run(
      data.chatId,
      data.title ?? null,
      data.customerName ?? null,
      data.enabled === false ? 0 : 1,
    );
    return;
  }
  db.prepare(
    `UPDATE "TelegramChat"
     SET "title" = COALESCE(?, "title"),
         "customerName" = COALESCE(?, "customerName"),
         "enabled" = COALESCE(?, "enabled"),
         "updatedAt" = datetime('now')
     WHERE "chatId" = ?`,
  ).run(
    data.title ?? null,
    data.customerName === undefined ? null : data.customerName,
    data.enabled === undefined ? null : data.enabled ? 1 : 0,
    data.chatId,
  );
}

/** 後台專用：可清空客戶名稱 */
export function saveTelegramChatBinding(
  chatId: string,
  customerName: string | null,
  enabled: boolean,
  title?: string | null,
): void {
  const existing = findTelegramChat(chatId);
  if (!existing) {
    db.prepare(
      `INSERT INTO "TelegramChat" ("chatId","title","customerName","enabled","createdAt","updatedAt")
       VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))`,
    ).run(chatId, title ?? null, customerName, enabled ? 1 : 0);
    return;
  }
  db.prepare(
    `UPDATE "TelegramChat"
     SET "title" = COALESCE(?, "title"),
         "customerName" = ?,
         "enabled" = ?,
         "updatedAt" = datetime('now')
     WHERE "chatId" = ?`,
  ).run(title ?? null, customerName, enabled ? 1 : 0, chatId);
}

export function findTelegramChat(chatId: string): TelegramChatRow | undefined {
  return db
    .prepare<[string], TelegramChatRow>(`SELECT * FROM "TelegramChat" WHERE "chatId" = ?`)
    .get(chatId);
}

export function listTelegramChats(): TelegramChatRow[] {
  return db
    .prepare<unknown[], TelegramChatRow>(
      `SELECT * FROM "TelegramChat" ORDER BY datetime("updatedAt") DESC`,
    )
    .all();
}

export function deleteTelegramChat(chatId: string): void {
  db.prepare(`DELETE FROM "TelegramChat" WHERE "chatId" = ?`).run(chatId);
  db.prepare(`DELETE FROM "TelegramPending" WHERE "chatId" = ?`).run(chatId);
}

export function createTelegramPending(data: {
  id: string;
  chatId: string;
  userId: string;
  qty: number;
  customerName: string;
  storeId: number;
}): void {
  db.prepare(`DELETE FROM "TelegramPending" WHERE datetime("createdAt") < datetime('now', '-30 minutes')`).run();
  db.prepare(
    `INSERT INTO "TelegramPending" ("id","chatId","userId","qty","customerName","storeId","createdAt")
     VALUES (@id, @chatId, @userId, @qty, @customerName, @storeId, datetime('now'))`,
  ).run(data);
}

export function findTelegramPending(id: string): TelegramPendingRow | undefined {
  return db
    .prepare<[string], TelegramPendingRow>(`SELECT * FROM "TelegramPending" WHERE "id" = ?`)
    .get(id);
}

export function deleteTelegramPending(id: string): void {
  db.prepare(`DELETE FROM "TelegramPending" WHERE "id" = ?`).run(id);
}

/** 未使用且國家為台灣的卡，依 id 由舊到新 */
export function listUnusedTaiwan(storeId: number, limit: number): EsimRow[] {
  const rows = db
    .prepare<[number, number], EsimRow>(
      `SELECT * FROM "Esim"
       WHERE "status" = 'UNUSED'
         AND ("storeId" = ? OR ("storeId" IS NULL AND ? = 1))
       ORDER BY "id" ASC`,
    )
    .all(storeId, storeId);
  return rows
    .filter((r) => /台灣|臺灣|taiwan/i.test(r.country ?? ""))
    .slice(0, Math.max(0, limit));
}
