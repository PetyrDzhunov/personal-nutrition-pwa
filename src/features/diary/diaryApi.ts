import { dbExecute } from "../../db/client";
import type { DbParam } from "../../db/types";
import type { DiarySnapshot, NewDiaryEntry } from "./logic";

const INSERT_ENTRY_SQL = `
  INSERT INTO diary_entries (
    date, meal_id, source_type, source_id, label, details, servings, grams,
    kcal, protein_g, carbs_g, fat_g, fiber_g, sugars_g, sodium_mg
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

const UPDATE_ENTRY_SQL = `
  UPDATE diary_entries SET
    date = ?,
    meal_id = ?,
    label = ?,
    details = ?,
    servings = ?,
    grams = ?,
    kcal = ?,
    protein_g = ?,
    carbs_g = ?,
    fat_g = ?,
    fiber_g = ?,
    sugars_g = ?,
    sodium_mg = ?,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = ?
`;

const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

const COPY_COLUMNS_SQL = `
  date, meal_id, source_type, source_id, label, details, servings, grams,
  kcal, protein_g, carbs_g, fat_g, fiber_g, sugars_g, sodium_mg,
  logged_at, created_at, updated_at
`;

const COPY_VALUES_SQL = `
  ?, meal_id, source_type, source_id, label, details, servings, grams,
  kcal, protein_g, carbs_g, fat_g, fiber_g, sugars_g, sodium_mg,
  ${NOW_SQL}, ${NOW_SQL}, ${NOW_SQL}
`;

export type CopyScope = "meal" | "day";

export type DiaryEntryUpdate = {
  id: number;
  date: string;
  mealId: number;
  label: string;
  details: string | null;
  servings: number;
  grams: number | null;
  snapshot: DiarySnapshot;
};

export async function insertDiaryEntry(entry: NewDiaryEntry): Promise<void> {
  await dbExecute(INSERT_ENTRY_SQL, [
    entry.date,
    entry.mealId,
    entry.sourceType,
    entry.sourceId,
    entry.label,
    entry.details,
    entry.servings,
    entry.grams,
    entry.snapshot.kcal,
    entry.snapshot.protein_g,
    entry.snapshot.carbs_g,
    entry.snapshot.fat_g,
    entry.snapshot.fiber_g,
    entry.snapshot.sugars_g,
    entry.snapshot.sodium_mg,
  ]);
}

export async function updateDiaryEntry(entry: DiaryEntryUpdate): Promise<void> {
  await dbExecute(UPDATE_ENTRY_SQL, [
    entry.date,
    entry.mealId,
    entry.label,
    entry.details,
    entry.servings,
    entry.grams,
    entry.snapshot.kcal,
    entry.snapshot.protein_g,
    entry.snapshot.carbs_g,
    entry.snapshot.fat_g,
    entry.snapshot.fiber_g,
    entry.snapshot.sugars_g,
    entry.snapshot.sodium_mg,
    entry.id,
  ]);
}

export async function deleteDiaryEntry(id: number): Promise<void> {
  await dbExecute("DELETE FROM diary_entries WHERE id = ?", [id]);
}

export async function copyDiaryEntries(
  sourceDate: string,
  targetDate: string,
  scope: CopyScope,
  mealId?: number,
): Promise<number> {
  if (sourceDate === targetDate) {
    throw new Error("Целевата дата трябва да е различна от изходната.");
  }
  if (scope === "meal" && (mealId == null || !Number.isFinite(mealId))) {
    throw new Error("Избери хранене за копиране.");
  }
  const scopeSql = scope === "meal" ? " AND meal_id = ?" : "";
  const params: DbParam[] =
    scope === "meal" ? [targetDate, sourceDate, mealId ?? 0] : [targetDate, sourceDate];
  const result = await dbExecute(
    `INSERT INTO diary_entries (${COPY_COLUMNS_SQL})
     SELECT ${COPY_VALUES_SQL}
     FROM diary_entries
     WHERE date = ?${scopeSql}
     ORDER BY meal_id, id`,
    params,
  );
  return result.changes;
}
