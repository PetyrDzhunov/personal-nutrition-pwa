import { dbQuery } from "../db/client";
import type { FoodRow } from "../db/models";

export type FoodSearchFilters = {
  source?: "all" | "usda" | "off" | "user";
  limit?: number;
};

export function searchTokens(term: string): string[] {
  return (term.toLocaleLowerCase("bg-BG").match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, 8);
}

export function toFtsQuery(term: string): string | null {
  const tokens = searchTokens(term);
  if (tokens.length === 0) {
    return null;
  }
  return tokens.map((token) => `"${token.replaceAll('"', '""')}"*`).join(" AND ");
}

export function escapeLike(term: string): string {
  return term.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

export async function searchFoods(
  term: string,
  filters: FoodSearchFilters = {},
): Promise<FoodRow[]> {
  const trimmed = term.trim();
  const limit = Math.min(Math.max(filters.limit ?? 40, 1), 100);
  const source = filters.source ?? "all";
  const sourceSql = source === "all" ? "" : " AND f.source = ?";
  const sourceParams: string[] = source === "all" ? [] : [source];

  if (trimmed === "") {
    return dbQuery<FoodRow>(
      `SELECT f.* FROM foods f WHERE 1 = 1${sourceSql} ORDER BY f.updated_at DESC, f.id DESC LIMIT ?`,
      [...sourceParams, limit],
    );
  }

  const ftsQuery = toFtsQuery(trimmed);
  const results: FoodRow[] = [];
  const seen = new Set<number>();
  const add = (rows: FoodRow[]) => {
    for (const row of rows) {
      if (!seen.has(row.id)) {
        seen.add(row.id);
        results.push(row);
      }
    }
  };

  add(
    await dbQuery<FoodRow>(
      `SELECT f.* FROM foods f WHERE f.barcode = ?${sourceSql} ORDER BY f.source = 'user' DESC, f.id LIMIT ?`,
      [trimmed, ...sourceParams, limit],
    ),
  );

  const digits = trimmed.replace(/\D/g, "");
  if (digits.length >= 6 && digits !== trimmed) {
    add(
      await dbQuery<FoodRow>(`SELECT f.* FROM foods f WHERE f.barcode = ?${sourceSql} LIMIT ?`, [
        digits,
        ...sourceParams,
        limit,
      ]),
    );
  }

  if (ftsQuery) {
    add(
      await dbQuery<FoodRow>(
        `SELECT f.* FROM foods_fts
         JOIN foods f ON f.id = foods_fts.rowid
         WHERE foods_fts MATCH ?${sourceSql}
         ORDER BY bm25(foods_fts), f.is_verified DESC, f.id
         LIMIT ?`,
        [ftsQuery, ...sourceParams, limit],
      ),
    );
  }

  if (results.length < Math.min(limit, 10)) {
    const like = `%${escapeLike(trimmed)}%`;
    add(
      await dbQuery<FoodRow>(
        `SELECT f.* FROM foods f
         WHERE (f.name LIKE ? ESCAPE '\\' OR f.brand LIKE ? ESCAPE '\\' OR f.aliases LIKE ? ESCAPE '\\' OR f.barcode LIKE ? ESCAPE '\\')
         ${sourceSql}
         ORDER BY f.is_verified DESC, f.name LIMIT ?`,
        [like, like, like, like, ...sourceParams, limit],
      ),
    );
  }

  return results.slice(0, limit);
}

export async function findFoodByBarcode(barcode: string): Promise<FoodRow | null> {
  const normalized = barcode.trim();
  if (!normalized) {
    return null;
  }
  const rows = await dbQuery<FoodRow>(
    "SELECT * FROM foods WHERE barcode = ? ORDER BY source = 'user' DESC, is_verified DESC, id LIMIT 1",
    [normalized],
  );
  return rows[0] ?? null;
}
