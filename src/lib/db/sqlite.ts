import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

interface SqliteStatement {
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
  run(...params: unknown[]): unknown;
}

interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
}

const DEFAULT_USERNAME = "qy286";
const DEFAULT_PASSWORD = "22021987";

const DB_PATH = path.resolve(process.cwd(), "data", "rubik-mcp.sqlite");

let dbInstance: SqliteDatabase | null = null;

function openNativeSqlite(dbPath: string): SqliteDatabase {
  if (typeof (globalThis as { Bun?: unknown }).Bun !== "undefined") {
    const req = createRequire(import.meta.url);
    const { Database } = req("bun:" + "sqlite") as {
      Database: new (filename: string) => SqliteDatabase;
    };
    return new Database(dbPath);
  }

  // Use Node 22.3+/24 native process.getBuiltinModule to bypass Next.js webpack require interception
  const getBuiltin = (
    process as unknown as {
      getBuiltinModule?: (id: string) => {
        DatabaseSync: new (filename: string) => SqliteDatabase;
      } | undefined;
    }
  ).getBuiltinModule;

  const sqliteMod = getBuiltin?.("node:sqlite");
  if (!sqliteMod) {
    throw new Error(
      "Built-in node:sqlite is unavailable. Please run Next.js on Node.js >= 22.5 (current: " +
        process.version +
        ")."
    );
  }

  return new sqliteMod.DatabaseSync(dbPath);
}

export function hashPassword(password: string, existingSalt?: string): string {
  const salt = existingSalt ?? crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(":");
  if (!salt || !key) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(key, "hex");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function initializeSchema(db: SqliteDatabase): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS render_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      output_path TEXT NOT NULL,
      moves_json_path TEXT,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      duration_ms INTEGER,
      format TEXT NOT NULL,
      source TEXT NOT NULL,
      config_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS render_jobs (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      progress REAL NOT NULL DEFAULT 0,
      current_frame INTEGER NOT NULL DEFAULT 0,
      total_frames INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL,
      config_json TEXT,
      result_json TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT
    );
  `);

  // Seed default account qy286 | 22021987 if not present
  const existing = db
    .prepare("SELECT id FROM users WHERE username = ?")
    .get(DEFAULT_USERNAME) as { id: number } | undefined;

  if (!existing) {
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)"
    ).run(DEFAULT_USERNAME, hashPassword(DEFAULT_PASSWORD), now);
  }

  // Seed default MCP token in settings if not present
  const existingToken = db
    .prepare("SELECT value FROM settings WHERE key = ?")
    .get("mcp_api_key") as { value: string } | undefined;

  if (!existingToken) {
    const token = `rmcp_${crypto.randomBytes(16).toString("hex")}`;
    db.prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)"
    ).run("mcp_api_key", token, new Date().toISOString());
  }
}

export function getDb(): SqliteDatabase {
  if (!dbInstance) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    dbInstance = openNativeSqlite(DB_PATH);
    initializeSchema(dbInstance);
  }
  return dbInstance;
}

export function getDbPath(): string {
  return DB_PATH;
}
