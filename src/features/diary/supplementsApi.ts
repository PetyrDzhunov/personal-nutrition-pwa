import { dbExecute } from "../../db/client";
import type { SupplementKey } from "../../db/models";
import type { DbParam } from "../../db/types";

const UPSERT_SUPPLEMENT_SQL = `INSERT INTO supplement_logs (date, supplement_key, updated_at)
  VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  ON CONFLICT (date, supplement_key) DO UPDATE SET updated_at = excluded.updated_at`;

const DELETE_SUPPLEMENT_SQL = "DELETE FROM supplement_logs WHERE date = ? AND supplement_key = ?";

export function supplementToggleStatement(
  date: string,
  key: SupplementKey,
  taken: boolean,
): { sql: string; params: DbParam[] } {
  if (taken) {
    return { sql: UPSERT_SUPPLEMENT_SQL, params: [date, key] };
  }
  return { sql: DELETE_SUPPLEMENT_SQL, params: [date, key] };
}

export async function setSupplementTaken(
  date: string,
  key: SupplementKey,
  taken: boolean,
): Promise<void> {
  const { sql, params } = supplementToggleStatement(date, key, taken);
  await dbExecute(sql, params);
}
