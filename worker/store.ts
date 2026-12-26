import type { NoteVisibility, PublishedNote, PublishedNoteSummary } from "../shared/api.ts";
import { normalizeDoodleSpec, type DoodleSpec } from "../shared/doodle.ts";
import { normalizeNoteStructure, type NoteStructure } from "../shared/note.ts";
import { validateEditorialPublishedContent, validatePublishedContent } from "../shared/publishing.ts";
import { DEFAULT_SETTINGS, sanitizeSettings, type Settings } from "../shared/settings.ts";
import { normalizeStickers, type StickerItem } from "../shared/stickers.ts";
import { logEvent } from "./log.ts";

/** D1 数据访问层。新版快照严格校验且不改写；旧版数据以及不再符合当前契约的快照使用兼容规范化。 */

export type ApiKeyRecord = { id: string; name: string; revokedAt: number | null };

/** Owner of notes published without an API key (reserved by migration 0004). */
export const ANONYMOUS_OWNER = "anonymous";

export type NoteRow = {
  id: string;
  /** Absent until migration 0003 is applied. */
  schema_version?: 0 | 1;
  api_key_id: string;
  visibility: NoteVisibility;
  title: string;
  summary: string;
  language: "zh" | "en";
  template: string;
  layout: string;
  note_json: string;
  settings_json: string;
  stickers_json: string;
  doodle_json: string | null;
  /** Absent until migration 0004 is applied; set only for anonymous notes. */
  client_hash?: string | null;
  manage_token_hash?: string | null;
  created_at: number;
  updated_at: number;
};

export type NewNote = {
  id: string;
  schemaVersion: 0 | 1;
  apiKeyId: string;
  visibility: NoteVisibility;
  language: "zh" | "en";
  template: string;
  note: NoteStructure;
  settings: Settings;
  stickers: StickerItem[];
  doodle?: DoodleSpec;
  /** Anonymous publications record the client hash and the hash of the returned manage token. */
  anonymous?: { clientHash: string; manageTokenHash: string };
  now: number;
};

const SUMMARY_COLUMNS =
  "id, api_key_id, visibility, title, summary, language, template, layout, created_at, updated_at";

/** 128 位随机数编码为 22 位 base64url，作为不可枚举的笔记 ID。 */
export function newNoteId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 256 位随机数的 base64url 编码，用于只保存哈希的凭据。 */
export function newSecretToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isNoteId(value: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(value);
}

export function toHex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

export async function findApiKey(db: D1Database, key: string): Promise<ApiKeyRecord | null> {
  const row = await db
    .prepare("SELECT id, name, revoked_at FROM api_keys WHERE key_hash = ?")
    .bind(await sha256Hex(key))
    .first<{ id: string; name: string; revoked_at: number | null }>();
  return row ? { id: row.id, name: row.name, revokedAt: row.revoked_at } : null;
}

export async function touchApiKey(db: D1Database, id: string, now: number): Promise<void> {
  await db.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").bind(now, id).run();
}

function noteSummaryText(note: NoteStructure): string {
  const text = note.summary || note.sections[0]?.content || "";
  const chars = Array.from(text.replace(/\s+/g, " ").trim());
  return chars.length > 140 ? `${chars.slice(0, 139).join("")}…` : chars.join("");
}

function noteInsert(db: D1Database, input: NewNote, claim?: PublishClaim): D1PreparedStatement {
  // Key-authenticated publishing does not name the 0004 columns, so it keeps working before that migration.
  const anonymous = input.anonymous ? ", client_hash, manage_token_hash" : "";
  return db
    .prepare(
      `INSERT INTO notes (id, api_key_id, visibility, title, summary, language, template, layout, note_json, settings_json,
        stickers_json, doodle_json, image_status, created_at, updated_at, schema_version${anonymous})
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${input.anonymous ? ", ?, ?" : ""}
       ${claim ? "WHERE EXISTS (SELECT 1 FROM idempotency_keys WHERE api_key_id = ? AND idempotency_key = ? AND owner_token = ? AND state = 'pending')" : ""}`,
    )
    .bind(
      input.id,
      input.apiKeyId,
      input.visibility,
      input.note.title,
      noteSummaryText(input.note),
      input.language,
      input.template,
      input.settings.layout,
      JSON.stringify(input.note.editorialDocument ?? input.note),
      JSON.stringify(input.settings),
      JSON.stringify(input.stickers),
      input.doodle ? JSON.stringify(input.doodle) : null,
      // 预览图功能已移除，保留列以兼容已有数据库，统一写入 disabled
      "disabled",
      input.now,
      input.now,
      input.schemaVersion,
      ...(input.anonymous ? [input.anonymous.clientHash, input.anonymous.manageTokenHash] : []),
      ...(claim ? [claim.apiKeyId, claim.key, claim.token] : []),
    );
}

/** A batch commits the note and its completed request together; stale owners insert nothing. */
export async function insertNote(db: D1Database, input: NewNote, claim?: PublishClaim): Promise<boolean> {
  if (!claim) {
    await noteInsert(db, input).run();
    return true;
  }
  const results = await db.batch([
    noteInsert(db, input, claim),
    db.prepare(`UPDATE idempotency_keys SET state = 'completed', owner_token = NULL, lease_until = 0
      WHERE api_key_id = ? AND idempotency_key = ? AND owner_token = ? AND state = 'pending'
      AND EXISTS (SELECT 1 FROM notes WHERE id = ?)`)
      .bind(claim.apiKeyId, claim.key, claim.token, input.id),
  ]);
  return results[0].meta.changes === 1;
}

export async function getNoteRow(db: D1Database, id: string): Promise<NoteRow | null> {
  return db.prepare("SELECT * FROM notes WHERE id = ?").bind(id).first<NoteRow>();
}

export async function updateVisibility(db: D1Database, id: string, apiKeyId: string, visibility: NoteVisibility, now: number): Promise<boolean> {
  const result = await db
    .prepare("UPDATE notes SET visibility = ?, updated_at = ? WHERE id = ? AND api_key_id = ?")
    .bind(visibility, now, id, apiKeyId)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

export async function deleteNote(db: D1Database, id: string, apiKeyId: string): Promise<NoteRow | null> {
  const row = await db.prepare("SELECT * FROM notes WHERE id = ? AND api_key_id = ?").bind(id, apiKeyId).first<NoteRow>();
  if (!row) return null;
  // Keep the completed request as a tombstone: delayed retries must not recreate deleted notes.
  await db.prepare("DELETE FROM notes WHERE id = ? AND api_key_id = ?").bind(id, apiKeyId).run();
  return row;
}

// ---------- 匿名发布 ----------

/** Anonymous notes created since a time: all of them, and those from one client. */
export async function countAnonymousNotes(db: D1Database, clientHash: string, since: number): Promise<{ total: number; client: number }> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(client_hash = ?), 0) AS client FROM notes
      WHERE api_key_id = '${ANONYMOUS_OWNER}' AND created_at > ?`)
    .bind(clientHash, since)
    .first<{ total: number; client: number }>();
  return { total: Number(row?.total ?? 0), client: Number(row?.client ?? 0) };
}

export async function deleteAnonymousNote(db: D1Database, id: string, tokenHash: string): Promise<boolean> {
  // As with key deletion, the completed idempotency record stays behind as a tombstone.
  const result = await db
    .prepare(`DELETE FROM notes WHERE id = ? AND api_key_id = '${ANONYMOUS_OWNER}' AND manage_token_hash = ?`)
    .bind(id, tokenHash)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/**
 * Drops the client hashes of anonymous publications older than the cutoff. Their idempotency records are scoped by the
 * same hash, so they go too. The notes themselves stay online and can still be deleted with their manage token.
 */
export async function forgetClients(db: D1Database, before: number, now: number): Promise<void> {
  await db.batch([
    db.prepare(`UPDATE notes SET client_hash = NULL
      WHERE api_key_id = '${ANONYMOUS_OWNER}' AND created_at < ? AND client_hash IS NOT NULL`).bind(before),
    // An old pending record may just have been taken over by a retry; leave it to its lease.
    db.prepare(`DELETE FROM idempotency_keys
      WHERE api_key_id GLOB '${ANONYMOUS_OWNER}:*' AND created_at < ? AND lease_until <= ?`).bind(before, now),
  ]);
}

// ---------- 分页 ----------

export type Cursor = { createdAt: number; id: string };

export function encodeCursor(row: { created_at: number; id: string }): string {
  return btoa(`${row.created_at}:${row.id}`).replace(/=+$/, "");
}

export function decodeCursor(value: string | null): Cursor | null {
  if (!value) return null;
  try {
    const [created, id] = atob(value).split(":");
    const createdAt = Number(created);
    return Number.isSafeInteger(createdAt) && id && isNoteId(id) ? { createdAt, id } : null;
  } catch {
    return null;
  }
}

export async function listNotes(
  db: D1Database,
  filter: { visibility?: "public"; apiKeyId?: string; template?: string; language?: string },
  cursor: Cursor | null,
  limit: number,
): Promise<{ rows: NoteRow[]; nextCursor: string | null }> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.visibility) {
    where.push("visibility = ?");
    params.push(filter.visibility);
  }
  if (filter.apiKeyId) {
    where.push("api_key_id = ?");
    params.push(filter.apiKeyId);
  }
  if (filter.template) {
    where.push("template = ?");
    params.push(filter.template);
  }
  if (filter.language) {
    where.push("language = ?");
    params.push(filter.language);
  }
  if (cursor) {
    where.push("(created_at < ? OR (created_at = ? AND id < ?))");
    params.push(cursor.createdAt, cursor.createdAt, cursor.id);
  }
  const sql = `SELECT ${SUMMARY_COLUMNS} FROM notes ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
    ORDER BY created_at DESC, id DESC LIMIT ?`;
  const { results } = await db.prepare(sql).bind(...params, limit + 1).all<NoteRow>();
  const rows = results.slice(0, limit);
  return { rows, nextCursor: results.length > limit ? encodeCursor(rows[rows.length - 1]) : null };
}

/** 站点地图用：最近的公开笔记 id 与更新时间。 */
export async function listPublicNoteDates(db: D1Database, limit: number): Promise<Array<{ id: string; updatedAt: string }>> {
  const { results } = await db
    .prepare("SELECT id, updated_at FROM notes WHERE visibility = 'public' ORDER BY created_at DESC, id DESC LIMIT ?")
    .bind(limit)
    .all<{ id: string; updated_at: number }>();
  return results.map((row) => ({ id: row.id, updatedAt: iso(row.updated_at) }));
}

// ---------- 幂等 ----------

export type PublishClaim = { apiKeyId: string; key: string; token: string; noteId: string };
export type PublishRequest = { note_id: string; request_hash: string; state: "pending" | "completed"; lease_until: number };

export async function findPublishRequest(db: D1Database, apiKeyId: string, key: string): Promise<PublishRequest | null> {
  return db.prepare(`SELECT note_id, request_hash, state, lease_until FROM idempotency_keys
    WHERE api_key_id = ? AND idempotency_key = ?`).bind(apiKeyId, key).first<PublishRequest>();
}

/** Atomic reservation, with a fenced lease so a terminated Worker cannot strand a key. */
export async function claimPublish(db: D1Database, apiKeyId: string, key: string, hash: string, now: number): Promise<
  { claim: PublishClaim } | { existing: PublishRequest }
> {
  const claim = { apiKeyId, key, token: crypto.randomUUID(), noteId: newNoteId() };
  const result = await db.prepare(`INSERT INTO idempotency_keys
    (api_key_id, idempotency_key, request_hash, note_id, created_at, state, owner_token, lease_until)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
    ON CONFLICT(api_key_id, idempotency_key) DO UPDATE SET
      owner_token = excluded.owner_token, lease_until = excluded.lease_until, note_id = excluded.note_id
    WHERE idempotency_keys.state = 'pending' AND idempotency_keys.lease_until <= ?
      AND idempotency_keys.request_hash = excluded.request_hash`)
    .bind(apiKeyId, key, hash, claim.noteId, now, claim.token, now + 120_000, now).run();
  if (result.meta.changes === 1) return { claim };
  const existing = await findPublishRequest(db, apiKeyId, key);
  if (!existing) throw new Error("Publish reservation disappeared");
  return { existing };
}

/** Retain the hash, but allow immediate retry after a known failure. Never release a newer owner. */
export async function releasePublish(db: D1Database, claim: PublishClaim): Promise<void> {
  await db.prepare(`UPDATE idempotency_keys SET lease_until = 0, owner_token = NULL
    WHERE api_key_id = ? AND idempotency_key = ? AND owner_token = ? AND state = 'pending'`)
    .bind(claim.apiKeyId, claim.key, claim.token).run();
}

// ---------- 输出 ----------

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

export function toSummary(row: NoteRow, origin: string): PublishedNoteSummary {
  return {
    id: row.id,
    url: `${origin}/n/${row.id}`,
    title: row.title,
    summary: row.summary,
    language: row.language,
    template: row.template,
    layout: row.layout,
    visibility: row.visibility,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function parseJson(text: string | null): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function toPublished(row: NoteRow, origin: string): PublishedNote | null {
  // Before migration 0003 the column is absent, and every row is a legacy publication.
  const version = row.schema_version ?? 0;
  if (version === 1) {
    const settings = parseJson(row.settings_json);
    const stored = parseJson(row.note_json);
    // The D1 version column denotes legacy vs strict snapshots (0/1). Native
    // snapshots use the existing JSON column, discriminated by document kind.
    if (isRecord(stored) && stored.kind === "editorial") {
      const doodle = parseJson(row.doodle_json);
      const native = validateEditorialPublishedContent({ document: stored,
        settings: isRecord(settings) ? { ...DEFAULT_SETTINGS, layout: "editorial", ...settings } : settings,
        stickers: parseJson(row.stickers_json), ...(row.doodle_json !== null ? { doodleSpec: doodle } : {}),
      });
      return native.ok ? { ...toSummary(row, origin), schemaVersion: 2, ...native.value } : null;
    }
    const content = validatePublishedContent({
      note: stored,
      // A setting added after this snapshot was written takes its default, which must keep the earlier rendering.
      settings: isRecord(settings) ? { ...DEFAULT_SETTINGS, ...settings } : settings,
      stickers: parseJson(row.stickers_json),
    });
    if (content.ok) return { ...toSummary(row, origin), schemaVersion: 1, ...content.value };
    // A stricter contract must not take a shared link offline: serve normalized content, marked as no longer
    // lossless, and leave the stored snapshot untouched.
    const [first] = content.issues;
    logEvent("note.snapshot_fallback", { noteId: row.id, issues: content.issues.length, path: first.path, code: first.code });
    return toLegacy(row, origin);
  }
  return version === 0 ? toLegacy(row, origin) : null;
}

/** Notes published before the strict contract, or no longer valid under it, are read through normalization. */
function toLegacy(row: NoteRow, origin: string): PublishedNote | null {
  const note = normalizeNoteStructure(parseJson(row.note_json));
  if (!note.ok) return null;
  const doodle = normalizeDoodleSpec(parseJson(row.doodle_json));
  return {
    ...toSummary(row, origin),
    schemaVersion: 0,
    note: note.value,
    settings: sanitizeSettings(parseJson(row.settings_json)),
    stickers: normalizeStickers(parseJson(row.stickers_json)),
    ...(doodle.ok ? { doodle: doodle.value } : {}),
  };
}
