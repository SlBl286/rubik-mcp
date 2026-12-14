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
