/// <reference lib="webworker" />

import sqlite3InitModule, {
  type Database,
  type SAHPoolUtil,
  type Sqlite3Static,
} from "@sqlite.org/sqlite-wasm";
import * as Comlink from "comlink";
import { migrations } from "./migrations";
import type { BatchStatement, DbInfo, DbParam, DbRow, DbWorkerApi, ExecuteResult } from "./types";

const DATABASE_PATH = "/nutrition.sqlite3";

let sqlite3: Sqlite3Static | null = null;
let pool: SAHPoolUtil | null = null;
let database: Database | null = null;

function requireDatabase(): Database {
  if (!database) {
    throw new Error("Локалната база още не е отворена.");
  }
  return database;
}

function requireSqlite(): Sqlite3Static {
  if (!sqlite3) {
    throw new Error("SQLite не е инициализиран.");
  }
  return sqlite3;
}

function executeStatement(sql: string, params: DbParam[] = []): ExecuteResult {
  const db = requireDatabase();
  const statement = db.prepare(sql);
  try {
    if (params.length > 0) {
      statement.bind(params);
    }
    statement.step();
  } finally {
    statement.finalize();
  }

  const changes = db.selectValue("SELECT changes()");
  const lastInsertRowid = db.selectValue("SELECT last_insert_rowid()");
  return {
    changes: typeof changes === "number" ? changes : Number(changes ?? 0),
    lastInsertRowid:
      typeof lastInsertRowid === "number" ? lastInsertRowid : Number(lastInsertRowid ?? 0),
  };
}

function applyMigrations(): number {
  const db = requireDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.selectObjects("SELECT version FROM schema_migrations");
  const applied = new Set(appliedRows.map((row) => Number(row.version)));
  const now = new Date().toISOString();

  for (const migration of [...migrations].sort((left, right) => left.version - right.version)) {
    if (applied.has(migration.version)) {
      continue;
    }

    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(migration.sql);
      const statement = db.prepare(
        "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
      );
      try {
        statement.bind([migration.version, migration.name, now]);
        statement.step();
      } finally {
        statement.finalize();
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  const versionRow = db.selectValue("SELECT COALESCE(MAX(version), 0) FROM schema_migrations");
  return typeof versionRow === "number" ? versionRow : Number(versionRow ?? 0);
}

function openDatabase(): void {
  if (!pool) {
    throw new Error("OPFS хранилището не е готово.");
  }

  database = new pool.OpfsSAHPoolDb(DATABASE_PATH);
  database.exec("PRAGMA foreign_keys = ON;");
  database.exec("PRAGMA busy_timeout = 5000;");
}

function closeDatabase(): void {
  if (database) {
    database.close();
    database = null;
  }
}

function currentInfo(schemaVersion: number): DbInfo {
  return {
    sqliteVersion: requireSqlite().version.libVersion,
    databasePath: DATABASE_PATH,
    schemaVersion,
  };
}

const api: DbWorkerApi = {
  async initialize(): Promise<DbInfo> {
    if (database) {
      const versionRow = database.selectValue(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
      );
      return currentInfo(typeof versionRow === "number" ? versionRow : Number(versionRow ?? 0));
    }

    sqlite3 = await sqlite3InitModule();
    pool = await sqlite3.installOpfsSAHPoolVfs({
      initialCapacity: 8,
      preserveOnInitFailure: true,
    });
    openDatabase();
    const schemaVersion = applyMigrations();
    return currentInfo(schemaVersion);
  },

  async query(sql: string, params: DbParam[] = []): Promise<DbRow[]> {
    const db = requireDatabase();
    return db.selectObjects(sql, params.length > 0 ? params : undefined) as DbRow[];
  },

  async execute(sql: string, params: DbParam[] = []): Promise<ExecuteResult> {
    return executeStatement(sql, params);
  },

  async batch(statements: BatchStatement[]): Promise<ExecuteResult[]> {
    const db = requireDatabase();
    const results: ExecuteResult[] = [];
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const statement of statements) {
        results.push(executeStatement(statement.sql, statement.params ?? []));
      }
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return results;
  },

  async exportDatabase(): Promise<Uint8Array> {
    const db = requireDatabase();
    return requireSqlite().capi.sqlite3_js_db_export(db, "main");
  },

  async importDatabase(data: Uint8Array): Promise<DbInfo> {
    if (!pool || !sqlite3) {
      throw new Error("SQLite не е инициализиран.");
    }

    closeDatabase();
    try {
      pool.unlink(DATABASE_PATH);
      await pool.importDb(DATABASE_PATH, data);
      openDatabase();
      const schemaVersion = applyMigrations();
      return currentInfo(schemaVersion);
    } catch (error) {
      openDatabase();
      throw error;
    }
  },
};

Comlink.expose(api);
