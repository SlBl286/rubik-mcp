import crypto from "node:crypto";
import { getDb } from "./sqlite";

export const SESSION_COOKIE_NAME = "rubik_mcp_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export interface AuthUser {
  id: number;
  username: string;
}

export interface RenderHistoryItem {
  id: number;
  kind: "video" | "image";
  outputPath: string;
  movesJsonPath: string | null;
  width: number;
  height: number;
  durationMs: number | null;
  format: string;
  source: "web" | "mcp";
  createdAt: string;
}

import { verifyPassword } from "./sqlite";

export function authenticateUser(
  username: string,
  password: string
): AuthUser | null {
  const db = getDb();
  const row = db
    .prepare("SELECT id, username, password_hash FROM users WHERE username = ?")
    .get(username.trim()) as
    | { id: number; username: string; password_hash: string }
    | undefined;

  if (!row) return null;
  if (!verifyPassword(password, row.password_hash)) return null;
  return { id: row.id, username: row.username };
}

export function createSession(userId: number): {
  token: string;
  expiresAt: number;
} {
  const db = getDb();
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  // Clean up expired sessions opportunistically
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);

  db.prepare(
    "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).run(token, userId, expiresAt, new Date(now).toISOString());

  return { token, expiresAt };
}

export function getSessionUser(token?: string | null): AuthUser | null {
  if (!token) return null;
  const db = getDb();
  const now = Date.now();
  const row = db
    .prepare(
      `SELECT u.id, u.username, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token) as
    | { id: number; username: string; expires_at: number }
    | undefined;

  if (!row) return null;
  if (row.expires_at < now) {
    db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
    return null;
  }
  return { id: row.id, username: row.username };
}

export function deleteSession(token?: string | null): void {
  if (!token) return;
  const db = getDb();
  db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
}

export function getSetting(key: string): string | null {
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setSetting(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).run(key, value, new Date().toISOString());
}

export function rotateMcpApiKey(): string {
  const next = `rmcp_${crypto.randomBytes(16).toString("hex")}`;
  setSetting("mcp_api_key", next);
  return next;
}

export function recordRenderHistory(entry: {
  kind: "video" | "image";
  outputPath: string;
  movesJsonPath?: string;
  width: number;
  height: number;
  durationMs?: number;
  format: string;
  source: "web" | "mcp";
  config?: unknown;
}): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO render_history
       (kind, output_path, moves_json_path, width, height, duration_ms, format, source, config_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      entry.kind,
      entry.outputPath,
      entry.movesJsonPath ?? null,
      entry.width,
      entry.height,
      entry.durationMs ?? null,
      entry.format,
      entry.source,
      entry.config ? JSON.stringify(entry.config) : null,
      new Date().toISOString()
    );
  } catch {
    // Non-fatal: never break rendering if history logging fails
  }
}

export function clearRenderHistory(): void {
  const db = getDb();
  db.prepare("DELETE FROM render_history").run();
}

export function listRenderHistory(limit = 20): RenderHistoryItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, kind, output_path, moves_json_path, width, height, duration_ms, format, source, created_at
       FROM render_history
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(limit) as Array<{
    id: number;
    kind: "video" | "image";
    output_path: string;
    moves_json_path: string | null;
    width: number;
    height: number;
    duration_ms: number | null;
    format: string;
    source: "web" | "mcp";
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    outputPath: r.output_path,
    movesJsonPath: r.moves_json_path,
    width: r.width,
    height: r.height,
    durationMs: r.duration_ms,
    format: r.format,
    source: r.source,
    createdAt: r.created_at,
  }));
}

export type RenderJobStatus = "queued" | "running" | "completed" | "failed";

export interface RenderJobRecord {
  id: string;
  status: RenderJobStatus;
  progress: number;
  currentFrame: number;
  totalFrames: number;
  source: "web" | "mcp";
  config?: unknown;
  result?: unknown;
  error?: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
}

interface RawRenderJobRow {
  id: string;
  status: RenderJobStatus;
  progress: number;
  current_frame: number;
  total_frames: number;
  source: "web" | "mcp";
  config_json: string | null;
  result_json: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
}

function mapRenderJobRow(row: RawRenderJobRow): RenderJobRecord {
  return {
    id: row.id,
    status: row.status,
    progress: row.progress,
    currentFrame: row.current_frame,
    totalFrames: row.total_frames,
    source: row.source,
    config: row.config_json ? JSON.parse(row.config_json) : undefined,
    result: row.result_json ? JSON.parse(row.result_json) : undefined,
    error: row.error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

export function createRenderJobRecord(entry: {
  id: string;
  totalFrames: number;
  source: "web" | "mcp";
  config?: unknown;
}): RenderJobRecord {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO render_jobs
     (id, status, progress, current_frame, total_frames, source, config_json, created_at, updated_at)
     VALUES (?, 'queued', 0, 0, ?, ?, ?, ?, ?)`
  ).run(
    entry.id,
    entry.totalFrames,
    entry.source,
    entry.config ? JSON.stringify(entry.config) : null,
    now,
    now
  );
  return {
    id: entry.id,
    status: "queued",
    progress: 0,
    currentFrame: 0,
    totalFrames: entry.totalFrames,
    source: entry.source,
    config: entry.config,
    result: undefined,
    error: null,
    createdAt: now,
    updatedAt: now,
    startedAt: null,
    completedAt: null,
  };
}

export function updateRenderJobRecord(
  id: string,
  patch: {
    status?: RenderJobStatus;
    progress?: number;
    currentFrame?: number;
    totalFrames?: number;
    result?: unknown;
    error?: string | null;
    startedAt?: string;
    completedAt?: string;
  }
): void {
  const db = getDb();
  const sets: string[] = ["updated_at = ?"];
  const params: unknown[] = [new Date().toISOString()];

  if (patch.status !== undefined) {
    sets.push("status = ?");
    params.push(patch.status);
  }
  if (patch.progress !== undefined) {
    sets.push("progress = ?");
    params.push(Math.max(0, Math.min(1, patch.progress)));
  }
  if (patch.currentFrame !== undefined) {
    sets.push("current_frame = ?");
    params.push(patch.currentFrame);
  }
  if (patch.totalFrames !== undefined) {
    sets.push("total_frames = ?");
    params.push(patch.totalFrames);
  }
  if (patch.result !== undefined) {
    sets.push("result_json = ?");
    params.push(JSON.stringify(patch.result));
  }
  if (patch.error !== undefined) {
    sets.push("error = ?");
    params.push(patch.error);
  }
  if (patch.startedAt !== undefined) {
    sets.push("started_at = ?");
    params.push(patch.startedAt);
  }
  if (patch.completedAt !== undefined) {
    sets.push("completed_at = ?");
    params.push(patch.completedAt);
  }

  params.push(id);
  db.prepare(`UPDATE render_jobs SET ${sets.join(", ")} WHERE id = ?`).run(
    ...params
  );
}

export function getRenderJobRecord(id: string): RenderJobRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, status, progress, current_frame, total_frames, source,
              config_json, result_json, error, created_at, updated_at, started_at, completed_at
       FROM render_jobs
       WHERE id = ?`
    )
    .get(id) as RawRenderJobRow | undefined;
  return row ? mapRenderJobRow(row) : null;
}

export function listRenderJobRecords(
  limit = 20,
  status?: RenderJobStatus
): RenderJobRecord[] {
  const db = getDb();
  const safeLimit = Math.max(1, Math.min(100, limit));
  const rows = (
    status
      ? db
          .prepare(
            `SELECT id, status, progress, current_frame, total_frames, source,
                    config_json, result_json, error, created_at, updated_at, started_at, completed_at
             FROM render_jobs
             WHERE status = ?
             ORDER BY created_at DESC
             LIMIT ?`
          )
          .all(status, safeLimit)
      : db
          .prepare(
            `SELECT id, status, progress, current_frame, total_frames, source,
                    config_json, result_json, error, created_at, updated_at, started_at, completed_at
             FROM render_jobs
             ORDER BY created_at DESC
             LIMIT ?`
          )
          .all(safeLimit)
  ) as RawRenderJobRow[];

  return rows.map(mapRenderJobRow);
}
