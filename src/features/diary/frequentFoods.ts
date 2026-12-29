import { dbQuery } from "../../db/client";
import type { FoodRow } from "../../db/models";
import type { DbParam } from "../../db/types";

export type FrequentFoodRow = FoodRow & {
  usage_count: number;
  last_used_at: string;
};

export type FrequentFoodsFilter = {
  source?: "all" | "usda" | "off" | "user";
  limit?: number;
};

export function frequentFoodsQuery(filters: FrequentFoodsFilter = {}): {
  sql: string;
  params: DbParam[];
} {
  const requestedLimit = filters.limit ?? 12;
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 50)
    : 12;
  const source = filters.source ?? "all";
  const sourceSql = source === "all" ? "" : " AND f.source = ?";
  const params: DbParam[] = source === "all" ? [limit] : [source, limit];
  return {
    sql: `SELECT f.*, COUNT(*) AS usage_count, MAX(e.logged_at) AS last_used_at
          FROM diary_entries e
          JOIN foods f ON f.id = e.source_id
          WHERE e.source_type = 'food' AND e.source_id IS NOT NULL${sourceSql}
          GROUP BY f.id
          ORDER BY usage_count DESC, last_used_at DESC, f.id
          LIMIT ?`,
    params,
  };
}

export async function listFrequentFoods(
  filters: FrequentFoodsFilter = {},
): Promise<FrequentFoodRow[]> {
  const { sql, params } = frequentFoodsQuery(filters);
  return dbQuery<FrequentFoodRow>(sql, params);
}
