export type DbParam = string | number | null;

export type DbRow = Record<string, string | number | null>;

export type ExecuteResult = {
  changes: number;
  lastInsertRowid: number;
};

export type DbInfo = {
  sqliteVersion: string;
  databasePath: string;
  schemaVersion: number;
};

export type BatchStatement = {
  sql: string;
  params?: DbParam[];
};

export interface DbWorkerApi {
  initialize(): Promise<DbInfo>;
  query(sql: string, params?: DbParam[]): Promise<DbRow[]>;
  execute(sql: string, params?: DbParam[]): Promise<ExecuteResult>;
  batch(statements: BatchStatement[]): Promise<ExecuteResult[]>;
  exportDatabase(): Promise<Uint8Array>;
  importDatabase(data: Uint8Array): Promise<DbInfo>;
}
