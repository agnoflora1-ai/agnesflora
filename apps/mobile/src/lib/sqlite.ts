/**
 * Offline SQLite storage architecture for AgnesFlora Android app.
 * PostgreSQL remains the authoritative database.
 *
 * SECURITY RULE:
 * NEVER store passwords, JWT access tokens, refresh tokens, or secrets in SQLite.
 * Sensitive credentials live strictly in Expo SecureStore.
 */
import * as SQLite from "expo-sqlite";
import type {
  OfflinePlantDraft,
  PendingUploadItem,
  PublicPlantSummary,
  SyncItemStatus,
} from "@agnesflora/shared-types";

const DB_NAME = "agnesflora_offline.db";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS cached_plants (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          common_name TEXT NOT NULL,
          scientific_name TEXT NOT NULL,
          category TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          cached_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS offline_drafts (
          client_draft_id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          sync_status TEXT NOT NULL DEFAULT 'PENDING',
          retry_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS pending_uploads (
          id TEXT PRIMARY KEY,
          draft_id TEXT NOT NULL,
          local_uri TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          file_size_bytes INTEGER NOT NULL,
          target_bucket TEXT NOT NULL,
          target_path TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          retry_count INTEGER NOT NULL DEFAULT 0,
          next_retry_at TEXT,
          last_error TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (draft_id) REFERENCES offline_drafts(client_draft_id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS sync_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          operation TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          retry_count INTEGER NOT NULL DEFAULT 0,
          next_retry_at TEXT,
          last_error TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sync_metadata (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_drafts_owner_status ON offline_drafts(owner_id, sync_status);
        CREATE INDEX IF NOT EXISTS idx_uploads_status ON pending_uploads(status, next_retry_at);
        CREATE INDEX IF NOT EXISTS idx_sync_queue_status ON sync_queue(status, next_retry_at);
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function initializeOfflineDatabase(): Promise<void> {
  await getDb();
}

export async function setSyncMetadata(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO sync_metadata (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, value, new Date().toISOString()]
  );
}

export async function getSyncMetadata(key: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM sync_metadata WHERE key = ?`,
    [key]
  );
  return row?.value ?? null;
}

export async function cacheApprovedPlants(items: PublicPlantSummary[]): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    for (const plant of items) {
      await db.runAsync(
        `INSERT INTO cached_plants (id, slug, common_name, scientific_name, category, payload_json, cached_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           common_name = excluded.common_name,
           scientific_name = excluded.scientific_name,
           category = excluded.category,
           payload_json = excluded.payload_json,
           cached_at = excluded.cached_at`,
        [
          plant.id,
          plant.slug,
          plant.common_name,
          plant.scientific_name,
          plant.category,
          JSON.stringify(plant),
          now,
        ]
      );
    }
  });
  await setSyncMetadata("plants_last_cached_at", now);
}

export async function readCachedPlants(): Promise<PublicPlantSummary[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ payload_json: string }>(
    `SELECT payload_json FROM cached_plants ORDER BY common_name ASC`
  );
  return rows.map((row) => JSON.parse(row.payload_json) as PublicPlantSummary);
}

export async function upsertOfflineDraft(draft: OfflinePlantDraft): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO offline_drafts (client_draft_id, owner_id, payload_json, sync_status, retry_count, last_error, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(client_draft_id) DO UPDATE SET
       payload_json = excluded.payload_json,
       sync_status = excluded.sync_status,
       retry_count = excluded.retry_count,
       last_error = excluded.last_error,
       updated_at = excluded.updated_at`,
    [
      draft.client_draft_id,
      draft.owner_id,
      JSON.stringify(draft.payload),
      draft.sync_status,
      draft.retry_count,
      draft.last_error ?? null,
      draft.updated_at,
    ]
  );
}

export async function enqueuePendingUpload(item: PendingUploadItem): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO pending_uploads
       (id, draft_id, local_uri, mime_type, file_size_bytes, target_bucket, target_path, status, retry_count, next_retry_at, last_error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      item.id,
      item.draft_id,
      item.local_uri,
      item.mime_type,
      item.file_size_bytes,
      item.target_bucket,
      item.target_path,
      item.status,
      item.retry_count,
      item.next_retry_at ?? null,
      item.last_error ?? null,
      item.created_at,
    ]
  );
}

export async function updateUploadRetryState(
  id: string,
  status: SyncItemStatus,
  retryCount: number,
  lastError?: string | null
): Promise<void> {
  const db = await getDb();
  const backoffSeconds = Math.min(3600, 15 * 2 ** Math.min(retryCount, 8));
  const nextRetry =
    status === "RETRY_WAIT" ? new Date(Date.now() + backoffSeconds * 1000).toISOString() : null;
  await db.runAsync(
    `UPDATE pending_uploads SET status = ?, retry_count = ?, next_retry_at = ?, last_error = ? WHERE id = ?`,
    [status, retryCount, nextRetry, lastError ?? null, id]
  );
}

export async function listOfflineDraftsForOwner(ownerId: string): Promise<OfflinePlantDraft[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    client_draft_id: string;
    owner_id: string;
    payload_json: string;
    sync_status: SyncItemStatus;
    retry_count: number;
    last_error: string | null;
    updated_at: string;
  }>(
    `SELECT * FROM offline_drafts WHERE owner_id = ? AND sync_status != 'SYNCED' ORDER BY updated_at DESC`,
    [ownerId]
  );
  return rows.map((r) => ({
    client_draft_id: r.client_draft_id,
    owner_id: r.owner_id,
    payload: JSON.parse(r.payload_json) as Record<string, unknown>,
    sync_status: r.sync_status,
    retry_count: r.retry_count,
    last_error: r.last_error,
    updated_at: r.updated_at,
  }));
}

export async function getOfflineDraft(
  clientDraftId: string
): Promise<OfflinePlantDraft | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{
    client_draft_id: string;
    owner_id: string;
    payload_json: string;
    sync_status: SyncItemStatus;
    retry_count: number;
    last_error: string | null;
    updated_at: string;
  }>(`SELECT * FROM offline_drafts WHERE client_draft_id = ? LIMIT 1`, [clientDraftId]);
  if (!row) return null;
  return {
    client_draft_id: row.client_draft_id,
    owner_id: row.owner_id,
    payload: JSON.parse(row.payload_json) as Record<string, unknown>,
    sync_status: row.sync_status,
    retry_count: row.retry_count,
    last_error: row.last_error,
    updated_at: row.updated_at,
  };
}

export async function deleteOfflineDraft(clientDraftId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM offline_drafts WHERE client_draft_id = ?`, [clientDraftId]);
}

export async function markDraftSynced(clientDraftId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `UPDATE offline_drafts SET sync_status = 'SYNCED', last_error = NULL, updated_at = ? WHERE client_draft_id = ?`,
    [new Date().toISOString(), clientDraftId]
  );
}

export async function listPendingUploadsForDraft(draftId: string): Promise<PendingUploadItem[]> {
  const db = await getDb();
  return db.getAllAsync<PendingUploadItem>(
    `SELECT * FROM pending_uploads WHERE draft_id = ? ORDER BY created_at ASC`,
    [draftId]
  );
}

export async function deletePendingUpload(uploadId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`DELETE FROM pending_uploads WHERE id = ?`, [uploadId]);
}

export async function getOfflineSummaryCounts(ownerId?: string): Promise<{
  cachedPlants: number;
  pendingDrafts: number;
  pendingUploads: number;
  lastSyncedAt: string | null;
}> {
  const db = await getDb();
  const cachedRow = await db.getFirstAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM cached_plants`
  );
  const draftsRow = ownerId
    ? await db.getFirstAsync<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM offline_drafts WHERE owner_id = ? AND sync_status != 'SYNCED'`,
        [ownerId]
      )
    : { cnt: 0 };
  const uploadsRow = await db.getFirstAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM pending_uploads WHERE status != 'SYNCED'`
  );
  const lastSyncedAt = await getSyncMetadata("plants_last_cached_at");
  return {
    cachedPlants: cachedRow?.cnt ?? 0,
    pendingDrafts: draftsRow?.cnt ?? 0,
    pendingUploads: uploadsRow?.cnt ?? 0,
    lastSyncedAt,
  };
}
