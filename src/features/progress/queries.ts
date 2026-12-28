import type { DiaryEntryRow } from "../../db/models";

/**
 * Всички ключове започват с "progress", за да може инвалидирането да е предвидимо.
 */
export const progressKeys = {
  profile: ["progress", "profile"] as const,
  weights: ["progress", "weights"] as const,
  measurements: ["progress", "measurements"] as const,
  water: ["progress", "water"] as const,
  activeGoal: (today: string) => ["progress", "active-goal", today] as const,
  diary: (start: string, end: string) => ["progress", "diary", start, end] as const,
};

export const PROFILE_SQL = "SELECT * FROM profile WHERE id = 1";
export const WEIGHTS_SQL = "SELECT * FROM weights ORDER BY date DESC";
export const MEASUREMENTS_SQL = "SELECT * FROM measurements ORDER BY date DESC, type ASC";
export const WATER_SQL = "SELECT * FROM water_logs ORDER BY date DESC";
export const ACTIVE_GOAL_SQL =
  "SELECT * FROM goals WHERE substr(effective_from, 1, 10) <= ? ORDER BY effective_from DESC, id DESC LIMIT 1";
export const DIARY_RANGE_SQL =
  "SELECT date, kcal, protein_g, carbs_g, fat_g FROM diary_entries WHERE date BETWEEN ? AND ? ORDER BY date ASC";
export const DIARY_UNTIL_SQL =
  "SELECT date, kcal, protein_g, carbs_g, fat_g FROM diary_entries WHERE date <= ? ORDER BY date ASC";

export const WEIGHT_UPSERT_SQL = `INSERT INTO weights (date, weight_kg, note, updated_at)
VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT(date) DO UPDATE SET
  weight_kg = excluded.weight_kg,
  note = excluded.note,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
export const WEIGHT_DELETE_SQL = "DELETE FROM weights WHERE date = ?";

export const MEASUREMENT_UPSERT_SQL = `INSERT INTO measurements (date, type, value_cm, updated_at)
VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT(date, type) DO UPDATE SET
  value_cm = excluded.value_cm,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
export const MEASUREMENT_DELETE_SQL = "DELETE FROM measurements WHERE id = ?";

/**
 * Добавя (или изважда) количество вода за деня.
 * При конфликт добавя делтатата към текущото количество и не пуска под 0.
 * Параметрите са [date, delta, delta]: първата делта се използва при нов запис
 * (MAX(0, ?) пази CHECK ограничението при отрицателна стойност), втората — при обновяване.
 */
export const WATER_ADJUST_SQL = `INSERT INTO water_logs (date, amount_ml, updated_at)
VALUES (?, MAX(0, ?), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT(date) DO UPDATE SET
  amount_ml = MAX(0, water_logs.amount_ml + ?),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
export const WATER_RESET_SQL = "DELETE FROM water_logs WHERE date = ?";

export type DiaryNutritionRow = Pick<
  DiaryEntryRow,
  "date" | "kcal" | "protein_g" | "carbs_g" | "fat_g"
>;
