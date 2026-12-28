import * as Comlink from "comlink";
import type { BatchStatement, DbInfo, DbParam, DbRow, DbWorkerApi, ExecuteResult } from "./types";

let worker: Worker | null = null;
let remote: Comlink.Remote<DbWorkerApi> | null = null;
let initialization: Promise<DbInfo> | null = null;

function getRemote(): Comlink.Remote<DbWorkerApi> {
  if (!remote) {
    if (typeof Worker === "undefined") {
      throw new Error("Този браузър не поддържа Web Workers за локалната база.");
    }
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    remote = Comlink.wrap<DbWorkerApi>(worker);
  }
  return remote;
}

export async function initializeDatabase(): Promise<DbInfo> {
  if (!initialization) {
    initialization = getRemote()
      .initialize()
      .catch((error: unknown) => {
        initialization = null;
        throw error;
      });
  }
  return initialization;
}

async function readyRemote(): Promise<Comlink.Remote<DbWorkerApi>> {
  await initializeDatabase();
  return getRemote();
}

export async function dbQuery<T extends object = DbRow>(
  sql: string,
  params: DbParam[] = [],
): Promise<T[]> {
  const client = await readyRemote();
  return (await client.query(sql, params)) as unknown as T[];
}

export async function dbExecute(sql: string, params: DbParam[] = []): Promise<ExecuteResult> {
  const client = await readyRemote();
  return client.execute(sql, params);
}

export async function dbBatch(statements: BatchStatement[]): Promise<ExecuteResult[]> {
  const client = await readyRemote();
  const sanitized = statements.map((statement) => ({
    sql: statement.sql,
    params: statement.params ?? [],
  }));
  return client.batch(sanitized);
}

export async function exportDatabase(): Promise<Uint8Array> {
  const client = await readyRemote();
  return client.exportDatabase();
}

export async function importDatabase(data: Uint8Array): Promise<DbInfo> {
  const client = await readyRemote();
  const info = await client.importDatabase(data);
  initialization = Promise.resolve(info);
  return info;
}

export function closeDatabaseConnection(): void {
  worker?.terminate();
  worker = null;
  remote = null;
  initialization = null;
}

type NutritionDebugApi = {
  initializeDatabase: typeof initializeDatabase;
  query: typeof dbQuery;
  execute: typeof dbExecute;
  batch: typeof dbBatch;
  exportDatabase: typeof exportDatabase;
  importDatabase: typeof importDatabase;
  close: typeof closeDatabaseConnection;
};

declare global {
  interface Window {
    __nutritionDebug?: NutritionDebugApi;
  }
}

if (import.meta.env.DEV && typeof window !== "undefined") {
  window.__nutritionDebug = {
    initializeDatabase,
    query: dbQuery,
    execute: dbExecute,
    batch: dbBatch,
    exportDatabase,
    importDatabase,
    close: closeDatabaseConnection,
  };
}
