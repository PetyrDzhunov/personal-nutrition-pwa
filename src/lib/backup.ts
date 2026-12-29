import { format } from "date-fns";
import { z } from "zod";
import { dbBatch, dbExecute, dbQuery, initializeDatabase } from "../db/client";
import { latestSchemaVersion } from "../db/migrations";
import {
  type DiaryEntryRow,
  type FoodRow,
  type FoodServingRow,
  type GoalsRow,
  type GroceryItemRow,
  MEASUREMENT_LABELS,
  type MealPlanItemRow,
  type MealPlanRow,
  type MealSlotRow,
  type MeasurementRow,
  type ProfileRow,
  type RecipeIngredientRow,
  type RecipeRow,
  type SavedMealItemRow,
  type SavedMealRow,
  SOURCE_LABELS,
  SUPPLEMENT_KEYS,
  type SupplementLogRow,
  type WaterLogRow,
  type WeightRow,
} from "../db/models";
import type { BatchStatement, DbParam } from "../db/types";
import { formatDisplayDate, toIsoDate } from "./dates";

export const BACKUP_FORMAT = "personal-nutrition-backup" as const;
export const BACKUP_VERSION = 1;
export const APP_VERSION = "0.1.0";
export const BACKUP_REMINDER_DAYS = 7;
export const MAX_IMPORT_STATEMENTS = 50_000;
export const SEED_SETTING_KEYS = [
  "food_seed_version",
  "food_seed_food_count",
  "food_seed_meta",
] as const;

const SEED_SETTING_KEY_SET = new Set<string>(SEED_SETTING_KEYS);

type SettingRow = {
  key: string;
  value: string;
  updated_at: string;
};

/* -------------------------------------------------------------------------- */
/*                                  File names                                */
/* -------------------------------------------------------------------------- */

export function backupFileName(date: Date = new Date()): string {
  return `nutrition-backup-${toIsoDate(date)}.json`;
}

export type CsvExportKind = "diary" | "foods" | "measurements" | "weights" | "water";

export const CSV_EXPORT_OPTIONS: ReadonlyArray<{ value: CsvExportKind; label: string }> = [
  { value: "diary", label: "Дневник" },
  { value: "foods", label: "Собствени храни" },
  { value: "measurements", label: "Измервания" },
  { value: "weights", label: "Тегло" },
  { value: "water", label: "Вода" },
];

const CSV_FILE_BASE: Record<CsvExportKind, string> = {
  diary: "diary",
  foods: "user-foods",
  measurements: "measurements",
  weights: "weights",
  water: "water",
};

export function csvFileName(kind: CsvExportKind, date: Date = new Date()): string {
  return `${CSV_FILE_BASE[kind]}-${toIsoDate(date)}.csv`;
}

/* -------------------------------------------------------------------------- */
/*                                    CSV                                     */
/* -------------------------------------------------------------------------- */

export type CsvCell = string | number | null | undefined;

function csvNumber(value: number): string {
  return Number.isFinite(value) ? String(value) : "";
}

/**
 * RFC 4180 quoting: a cell is quoted when it contains a comma, a double quote or
 * a line break, and embedded double quotes are doubled.
 */
export function csvEscape(cell: CsvCell): string {
  if (cell == null) {
    return "";
  }
  const text = typeof cell === "number" ? csvNumber(cell) : cell;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Serialises a matrix of cells to CSV with CRLF row endings and (by default) a
 * UTF-8 BOM so Excel detects the encoding. Delimiter is a comma, decimals use a
 * dot for machine correctness.
 */
export function rowsToCsv(rows: CsvCell[][], options: { bom?: boolean } = {}): string {
  if (rows.length === 0) {
    return "";
  }
  const body = rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
  const bom = options.bom === false ? "" : "\uFEFF";
  return `${bom}${body}\r\n`;
}

const DIARY_CSV_HEADERS = [
  "Дата",
  "Хранене",
  "Етикет",
  "Вид",
  "Порции",
  "Грамове",
  "kcal",
  "Протеин (г)",
  "Въглехидрати (г)",
  "Мазнини (г)",
  "Фибри (г)",
  "Захари (г)",
  "Натрий (мг)",
];

const DIARY_SOURCE_LABELS: Record<DiaryEntryRow["source_type"], string> = {
  food: "Храна",
  recipe: "Рецепта",
  saved_meal: "Запазено ястие",
  quick_add: "Бързо добавяне",
};

export type DiaryCsvRow = DiaryEntryRow & { meal_name: string };

export function buildDiaryCsv(rows: DiaryCsvRow[]): string {
  return rowsToCsv([
    DIARY_CSV_HEADERS,
    ...rows.map((row) => [
      formatDisplayDate(row.date),
      row.meal_name,
      row.label,
      DIARY_SOURCE_LABELS[row.source_type] ?? row.source_type,
      row.servings,
      row.grams,
      row.kcal,
      row.protein_g,
      row.carbs_g,
      row.fat_g,
      row.fiber_g,
      row.sugars_g,
      row.sodium_mg,
    ]),
  ]);
}

const FOOD_CSV_HEADERS = [
  "ID",
  "Източник",
  "ID в източника",
  "Баркод",
  "Марка",
  "Име",
  "Оригинално име",
  "Псевдоними",
  "Категория",
  "kcal/100 г",
  "Протеин/100 г",
  "Въглехидрати/100 г",
  "Мазнини/100 г",
  "Фибри/100 г",
  "Захари/100 г",
  "Натрий/100 г",
  "Сол/100 г",
  "Лиценз",
  "Дата на източника",
  "Проверена",
  "Създадена",
  "Обновена",
];

export function buildFoodsCsv(rows: FoodRow[]): string {
  return rowsToCsv([
    FOOD_CSV_HEADERS,
    ...rows.map((row) => [
      row.id,
      SOURCE_LABELS[row.source] ?? row.source,
      row.source_id,
      row.barcode,
      row.brand,
      row.name,
      row.name_original,
      row.aliases,
      row.category,
      row.kcal_100g,
      row.protein_100g,
      row.carbs_100g,
      row.fat_100g,
      row.fiber_100g,
      row.sugars_100g,
      row.sodium_100g,
      row.salt_100g,
      row.source_license,
      row.source_updated_at,
      row.is_verified,
      row.created_at,
      row.updated_at,
    ]),
  ]);
}

export function buildMeasurementsCsv(rows: MeasurementRow[]): string {
  return rowsToCsv([
    ["Дата", "Вид", "Стойност (см)"],
    ...rows.map((row) => [
      formatDisplayDate(row.date),
      MEASUREMENT_LABELS[row.type] ?? row.type,
      row.value_cm,
    ]),
  ]);
}

export function buildWeightsCsv(rows: WeightRow[]): string {
  return rowsToCsv([
    ["Дата", "Тегло (кг)", "Бележка"],
    ...rows.map((row) => [formatDisplayDate(row.date), row.weight_kg, row.note]),
  ]);
}

export function buildWaterCsv(rows: WaterLogRow[]): string {
  return rowsToCsv([
    ["Дата", "Вода (мл)"],
    ...rows.map((row) => [formatDisplayDate(row.date), row.amount_ml]),
  ]);
}

/** Builds the CSV text for a given export kind from the local database. */
export async function buildCsvExport(kind: CsvExportKind): Promise<string> {
  switch (kind) {
    case "diary": {
      const rows = await dbQuery<DiaryCsvRow>(
        `SELECT de.*, ms.name AS meal_name
         FROM diary_entries de
         JOIN meal_slots ms ON ms.id = de.meal_id
         ORDER BY de.date, ms.sort_order, ms.id, de.id`,
      );
      return buildDiaryCsv(rows);
    }
    case "foods": {
      const rows = await dbQuery<FoodRow>(
        "SELECT * FROM foods WHERE source = 'user' ORDER BY name COLLATE NOCASE, id",
      );
      return buildFoodsCsv(rows);
    }
    case "measurements": {
      const rows = await dbQuery<MeasurementRow>("SELECT * FROM measurements ORDER BY date, type");
      return buildMeasurementsCsv(rows);
    }
    case "weights": {
      const rows = await dbQuery<WeightRow>("SELECT * FROM weights ORDER BY date");
      return buildWeightsCsv(rows);
    }
    case "water": {
      const rows = await dbQuery<WaterLogRow>("SELECT * FROM water_logs ORDER BY date");
      return buildWaterCsv(rows);
    }
    default: {
      throw new Error("Непознат тип CSV експорт.");
    }
  }
}

/* -------------------------------------------------------------------------- */
/*                            Zod schema for backups                          */
/* -------------------------------------------------------------------------- */

const nullableText = z
  .string()
  .nullish()
  .transform((value) => value ?? null);

const nullableNonNegative = z
  .number()
  .min(0)
  .nullish()
  .transform((value) => value ?? null);

const nullablePositive = z
  .number()
  .positive()
  .nullish()
  .transform((value) => value ?? null);

const optionalTimestamp = z.string().min(1).optional();

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Очаква се дата във формат ГГГГ-ММ-ДД.");

const flag = z.union([z.literal(0), z.literal(1)]).default(0);

const profileSchema = z.object({
  id: z.number().int().optional(),
  display_name: nullableText,
  age_years: z
    .number()
    .int()
    .min(14)
    .max(120)
    .nullish()
    .transform((value) => value ?? null),
  sex: z
    .enum(["female", "male"])
    .nullish()
    .transform((value) => value ?? null),
  height_cm: nullablePositive,
  activity_level: z
    .enum(["sedentary", "light", "moderate", "active", "very_active"])
    .nullish()
    .transform((value) => value ?? null),
  goal_type: z
    .enum(["lose", "maintain", "gain"])
    .nullish()
    .transform((value) => value ?? null),
  target_weight_kg: nullablePositive,
  weekly_rate_kg: z
    .number()
    .min(0)
    .max(1)
    .nullish()
    .transform((value) => value ?? null),
  water_goal_ml: z
    .number()
    .int()
    .positive()
    .nullish()
    .transform((value) => value ?? null),
  onboarding_complete: flag,
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
});

const goalSchema = z.object({
  id: z.number().int().positive().optional(),
  effective_from: isoDate,
  calories: z.number().int().min(1).max(10_000),
  protein_g: z.number().min(0),
  carbs_g: z.number().min(0),
  fat_g: z.number().min(0),
  created_at: optionalTimestamp,
});

const settingSchema = z.object({
  key: z.string().min(1),
  value: z.string(),
  updated_at: optionalTimestamp,
});

const mealSlotSchema = z.object({
  id: z.number().int().positive(),
  key: z.string().min(1),
  name: z.string().min(1),
  sort_order: z.number().int().default(0),
  created_at: optionalTimestamp,
});

const foodServingSchema = z.object({
  id: z.number().int().positive().optional(),
  food_id: z.number().int().positive().optional(),
  label: z.string().min(1),
  grams: z.number().positive(),
  is_default: flag,
  sort_order: z.number().int().default(0),
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
});

const userFoodSchema = z.object({
  id: z.number().int().positive(),
  source: z.literal("user", {
    error: "Резервното копие може да съдържа само собствени храни (source = 'user').",
  }),
  source_id: nullableText,
  barcode: nullableText,
  brand: nullableText,
  name: z.string().min(1),
  name_original: nullableText,
  aliases: nullableText,
  category: nullableText,
  kcal_100g: z.number().min(0),
  protein_100g: nullableNonNegative,
  carbs_100g: nullableNonNegative,
  fat_100g: nullableNonNegative,
  fiber_100g: nullableNonNegative,
  sugars_100g: nullableNonNegative,
  sodium_100g: nullableNonNegative,
  salt_100g: nullableNonNegative,
  source_license: nullableText,
  source_updated_at: nullableText,
  is_verified: flag,
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
  servings: z.array(foodServingSchema).default([]),
});

const recipeIngredientSchema = z.object({
  id: z.number().int().positive().optional(),
  recipe_id: z.number().int().positive().optional(),
  food_id: z
    .number()
    .int()
    .positive()
    .nullish()
    .transform((value) => value ?? null),
  label: z.string().min(1),
  grams: z.number().positive(),
  kcal: z.number().min(0),
  protein_g: z.number().min(0).default(0),
  carbs_g: z.number().min(0).default(0),
  fat_g: z.number().min(0).default(0),
  fiber_g: nullableNonNegative,
  sort_order: z.number().int().default(0),
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
});

const recipeSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  description: nullableText,
  servings_count: z.number().positive(),
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
  ingredients: z.array(recipeIngredientSchema).default([]),
});

const savedMealItemSchema = z.object({
  id: z.number().int().positive().optional(),
  saved_meal_id: z.number().int().positive().optional(),
  item_type: z.enum(["food", "recipe"]),
  food_id: z
    .number()
    .int()
    .positive()
    .nullish()
    .transform((value) => value ?? null),
  recipe_id: z
    .number()
    .int()
    .positive()
    .nullish()
    .transform((value) => value ?? null),
  label: z.string().min(1),
  servings: z.number().positive(),
  grams: nullablePositive,
  kcal: z.number().min(0),
  protein_g: z.number().min(0).default(0),
  carbs_g: z.number().min(0).default(0),
  fat_g: z.number().min(0).default(0),
  fiber_g: nullableNonNegative,
  sort_order: z.number().int().default(0),
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
});

const savedMealSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
  items: z.array(savedMealItemSchema).default([]),
});

const diaryEntrySchema = z.object({
  id: z.number().int().positive().optional(),
  date: isoDate,
  meal_id: z.number().int().positive(),
  source_type: z.enum(["food", "recipe", "saved_meal", "quick_add"]),
  source_id: z
    .number()
    .int()
    .nullish()
    .transform((value) => value ?? null),
  label: z.string().min(1),
  details: nullableText,
  servings: z.number().positive(),
  grams: nullablePositive,
  kcal: z.number().min(0),
  protein_g: z.number().min(0).default(0),
  carbs_g: z.number().min(0).default(0),
  fat_g: z.number().min(0).default(0),
  fiber_g: nullableNonNegative,
  sugars_g: nullableNonNegative,
  sodium_mg: nullableNonNegative,
  logged_at: optionalTimestamp,
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
});

const supplementLogSchema = z.object({
  date: isoDate,
  supplement_key: z.enum(SUPPLEMENT_KEYS),
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
});

const weightSchema = z.object({
  date: isoDate,
  weight_kg: z.number().positive(),
  note: nullableText,
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
});

const measurementSchema = z.object({
  id: z.number().int().positive().optional(),
  date: isoDate,
  type: z.enum(["waist", "hips", "chest", "neck", "arm", "thigh", "calf"]),
  value_cm: z.number().positive(),
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
});

const waterLogSchema = z.object({
  date: isoDate,
  amount_ml: z.number().int().min(0),
  updated_at: optionalTimestamp,
});

const mealPlanItemSchema = z.object({
  id: z.number().int().positive().optional(),
  plan_id: z.number().int().positive().optional(),
  date: isoDate,
  meal_id: z.number().int().positive(),
  recipe_id: z
    .number()
    .int()
    .positive()
    .nullish()
    .transform((value) => value ?? null),
  saved_meal_id: z
    .number()
    .int()
    .positive()
    .nullish()
    .transform((value) => value ?? null),
  label: z.string().min(1),
  servings: z.number().positive(),
  sort_order: z.number().int().default(0),
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
});

const mealPlanSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  start_date: isoDate,
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
  items: z.array(mealPlanItemSchema).default([]),
});

const groceryItemSchema = z.object({
  id: z.number().int().positive().optional(),
  plan_id: z.number().int().positive(),
  name: z.string().min(1),
  quantity: z
    .number()
    .nullish()
    .transform((value) => value ?? null),
  unit: nullableText,
  checked: flag,
  created_at: optionalTimestamp,
  updated_at: optionalTimestamp,
});

const backupDataSchema = z.object({
  profile: z
    .array(profileSchema)
    .max(1, "Резервното копие може да съдържа само един профил.")
    .default([]),
  goals: z.array(goalSchema).default([]),
  settings: z.array(settingSchema).default([]),
  mealSlots: z.array(mealSlotSchema).default([]),
  userFoods: z.array(userFoodSchema).default([]),
  recipes: z.array(recipeSchema).default([]),
  savedMeals: z.array(savedMealSchema).default([]),
  diaryEntries: z.array(diaryEntrySchema).default([]),
  supplementLogs: z.array(supplementLogSchema).default([]),
  weights: z.array(weightSchema).default([]),
  measurements: z.array(measurementSchema).default([]),
  waterLogs: z.array(waterLogSchema).default([]),
  mealPlans: z.array(mealPlanSchema).default([]),
  groceryItems: z.array(groceryItemSchema).default([]),
});

const backupFileSchema = z
  .object({
    format: z.literal(BACKUP_FORMAT, {
      error: "Файлът не е резервно копие на това приложение.",
    }),
    version: z
      .number()
      .int()
      .min(1, "Версията на резервното копие трябва да е положително цяло число."),
    schemaVersion: z
      .number()
      .int()
      .min(1, "Версията на схемата трябва да е положително цяло число."),
    appVersion: z.string().min(1).default("unknown"),
    exportedAt: z
      .string()
      .min(1)
      .refine((value) => !Number.isNaN(Date.parse(value)), "Невалидна дата на експорт."),
    data: backupDataSchema,
  })
  .superRefine((backup, ctx) => {
    if (backup.version > BACKUP_VERSION) {
      ctx.addIssue({
        code: "custom",
        path: ["version"],
        message: `Резервното копие е от по-нова версия на формата (${backup.version}). Обнови приложението и опитай отново.`,
      });
    }
    if (backup.schemaVersion > latestSchemaVersion) {
      ctx.addIssue({
        code: "custom",
        path: ["schemaVersion"],
        message: `Резервното копие използва по-нова версия на схемата (${backup.schemaVersion}), а приложението поддържа до ${latestSchemaVersion}. Обнови приложението и опитай отново.`,
      });
    }
  });

export type BackupFile = z.infer<typeof backupFileSchema>;
export type BackupData = BackupFile["data"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validates an untrusted value as a backup. Missing/absent data sections become
 * empty arrays, while the envelope (format, version, schema version) is
 * validated. Throws a ZodError with Bulgarian messages on failure.
 */
export function validateBackup(value: unknown): BackupFile {
  const candidate = isRecord(value) && !isRecord(value.data) ? { ...value, data: {} } : value;
  return backupFileSchema.parse(candidate);
}

function backupIssueMessage(code: string): string {
  switch (code) {
    case "invalid_type":
      return "липсва или е с невалиден тип";
    case "too_small":
      return "стойността е под допустимия минимум";
    case "too_big":
      return "стойността е над допустимия максимум";
    case "invalid_format":
      return "невалиден формат";
    case "invalid_union":
      return "невалидна стойност";
    case "unrecognized_keys":
      return "съдържа непознати полета";
    default:
      return "невалидна стойност";
  }
}

/** Turns validation or import errors into a short Bulgarian message for the UI. */
export function formatBackupError(error: unknown): string {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    if (!issue) {
      return "Невалидно резервно копие.";
    }
    const hasBulgarianMessage = /[А-Яа-я]/u.test(issue.message);
    const message =
      issue.code === "custom" || hasBulgarianMessage
        ? issue.message
        : backupIssueMessage(issue.code);
    const path = issue.path.length > 0 ? `${issue.path.map(String).join(".")}: ` : "";
    const more = error.issues.length > 1 ? ` (и още ${error.issues.length - 1} проблема)` : "";
    return `Невалидно резервно копие — ${path}${message}${more}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Неочаквана грешка при работа с резервното копие.";
}

export function parseBackupJson(text: string): BackupFile {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("Файлът не е валиден JSON. Провери дали е изтеглен като резервно копие.");
  }
  return validateBackup(value);
}

export function serializeBackup(backup: BackupFile): string {
  return JSON.stringify(backup, null, 2);
}

export type BackupSummaryItem = {
  key: string;
  label: string;
  count: number;
  detail?: string;
};

export function summarizeBackup(backup: BackupFile): BackupSummaryItem[] {
  const data = backup.data;
  const servingCount = data.userFoods.reduce((total, food) => total + food.servings.length, 0);
  const ingredientCount = data.recipes.reduce(
    (total, recipe) => total + recipe.ingredients.length,
    0,
  );
  const savedMealItemCount = data.savedMeals.reduce((total, meal) => total + meal.items.length, 0);
  const planItemCount = data.mealPlans.reduce((total, plan) => total + plan.items.length, 0);

  const items: BackupSummaryItem[] = [
    { key: "profile", label: "Профил", count: data.profile.length },
    { key: "goals", label: "Цели (история)", count: data.goals.length },
    { key: "settings", label: "Настройки", count: data.settings.length },
    { key: "mealSlots", label: "Хранения", count: data.mealSlots.length },
    {
      key: "userFoods",
      label: "Собствени храни",
      count: data.userFoods.length,
      ...(servingCount > 0 ? { detail: `${servingCount} порции` } : {}),
    },
    {
      key: "recipes",
      label: "Рецепти",
      count: data.recipes.length,
      ...(ingredientCount > 0 ? { detail: `${ingredientCount} съставки` } : {}),
    },
    {
      key: "savedMeals",
      label: "Запазени ястия",
      count: data.savedMeals.length,
      ...(savedMealItemCount > 0 ? { detail: `${savedMealItemCount} елемента` } : {}),
    },
    { key: "diaryEntries", label: "Записи в дневника", count: data.diaryEntries.length },
    { key: "supplementLogs", label: "Добавки", count: data.supplementLogs.length },
    { key: "weights", label: "Тегло", count: data.weights.length },
    { key: "measurements", label: "Измервания", count: data.measurements.length },
    { key: "waterLogs", label: "Вода", count: data.waterLogs.length },
    {
      key: "mealPlans",
      label: "Седмични планове",
      count: data.mealPlans.length,
      ...(planItemCount > 0 ? { detail: `${planItemCount} позиции` } : {}),
    },
    { key: "groceryItems", label: "Пазаруване", count: data.groceryItems.length },
  ];
  return items;
}

/* -------------------------------------------------------------------------- */
/*                              Backup creation                               */
/* -------------------------------------------------------------------------- */

/**
 * Collects all user data (never the USDA/Open Food Facts seed catalogue) and
 * returns a validated backup document.
 */
export async function createBackup(now: Date = new Date()): Promise<BackupFile> {
  const info = await initializeDatabase();

  const [profileRows, goalRows, settingRows, slotRows, foodRows] = await Promise.all([
    dbQuery<ProfileRow>("SELECT * FROM profile WHERE id = 1"),
    dbQuery<GoalsRow>("SELECT * FROM goals ORDER BY effective_from, id"),
    dbQuery<SettingRow>("SELECT * FROM settings ORDER BY key"),
    dbQuery<MealSlotRow>("SELECT * FROM meal_slots ORDER BY sort_order, id"),
    dbQuery<FoodRow>("SELECT * FROM foods WHERE source = 'user' ORDER BY id"),
  ]);

  const [servingRows, recipeRows, ingredientRows, savedMealRows, savedMealItemRows] =
    await Promise.all([
      dbQuery<FoodServingRow>(
        `SELECT fs.* FROM food_servings fs
         JOIN foods f ON f.id = fs.food_id
         WHERE f.source = 'user'
         ORDER BY fs.food_id, fs.sort_order, fs.id`,
      ),
      dbQuery<RecipeRow>("SELECT * FROM recipes ORDER BY id"),
      dbQuery<RecipeIngredientRow>(
        "SELECT * FROM recipe_ingredients ORDER BY recipe_id, sort_order, id",
      ),
      dbQuery<SavedMealRow>("SELECT * FROM saved_meals ORDER BY id"),
      dbQuery<SavedMealItemRow>(
        "SELECT * FROM saved_meal_items ORDER BY saved_meal_id, sort_order, id",
      ),
    ]);

  const [diaryRows, supplementRows, weightRows, measurementRows, waterRows, planRows] =
    await Promise.all([
      dbQuery<DiaryEntryRow>("SELECT * FROM diary_entries ORDER BY date, id"),
      dbQuery<SupplementLogRow>("SELECT * FROM supplement_logs ORDER BY date, supplement_key"),
      dbQuery<WeightRow>("SELECT * FROM weights ORDER BY date"),
      dbQuery<MeasurementRow>("SELECT * FROM measurements ORDER BY date, id"),
      dbQuery<WaterLogRow>("SELECT * FROM water_logs ORDER BY date"),
      dbQuery<MealPlanRow>("SELECT * FROM meal_plans ORDER BY id"),
    ]);

  const [planItemRows, groceryRows] = await Promise.all([
    dbQuery<MealPlanItemRow>(
      "SELECT * FROM meal_plan_items ORDER BY plan_id, date, sort_order, id",
    ),
    dbQuery<GroceryItemRow>("SELECT * FROM grocery_items ORDER BY plan_id, id"),
  ]);

  const userFoods = foodRows.map((food) => ({
    ...food,
    servings: servingRows.filter((serving) => serving.food_id === food.id),
  }));
  const recipes = recipeRows.map((recipe) => ({
    ...recipe,
    ingredients: ingredientRows.filter((ingredient) => ingredient.recipe_id === recipe.id),
  }));
  const savedMeals = savedMealRows.map((meal) => ({
    ...meal,
    items: savedMealItemRows.filter((item) => item.saved_meal_id === meal.id),
  }));
  const mealPlans = planRows.map((plan) => ({
    ...plan,
    items: planItemRows.filter((item) => item.plan_id === plan.id),
  }));

  return validateBackup({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    schemaVersion: info.schemaVersion,
    appVersion: APP_VERSION,
    exportedAt: now.toISOString(),
    data: {
      profile: profileRows,
      goals: goalRows,
      settings: settingRows,
      mealSlots: slotRows,
      userFoods,
      recipes,
      savedMeals,
      diaryEntries: diaryRows,
      supplementLogs: supplementRows,
      weights: weightRows,
      measurements: measurementRows,
      waterLogs: waterRows,
      mealPlans,
      groceryItems: groceryRows,
    },
  });
}

/* -------------------------------------------------------------------------- */
/*                                 Import plan                                */
/* -------------------------------------------------------------------------- */

const DEFAULT_MEAL_SLOTS = [
  { key: "breakfast", name: "Закуска", sort_order: 10 },
  { key: "lunch", name: "Обяд", sort_order: 20 },
  { key: "dinner", name: "Вечеря", sort_order: 30 },
  { key: "snack", name: "Междинно", sort_order: 40 },
] as const;

export type ImportIdStarts = {
  mealSlots: number;
  foods: number;
  recipes: number;
  savedMeals: number;
  mealPlans: number;
};

type ImportSlot = {
  id: number;
  key: string;
  name: string;
  sort_order: number;
  created_at?: string;
};

function buildIdMap(items: Array<{ id: number }>, startId: number): Map<number, number> {
  const map = new Map<number, number>();
  items.forEach((item, index) => {
    map.set(item.id, startId + index);
  });
  return map;
}

function requireMapped(map: Map<number, number>, oldId: number, description: string): number {
  const mapped = map.get(oldId);
  if (mapped === undefined) {
    throw new Error(
      `Резервното копие съдържа ${description} с непознат идентификатор (${oldId}). Данните не са променени.`,
    );
  }
  return mapped;
}

function mappedOrNull(map: Map<number, number>, oldId: number | null): number | null {
  if (oldId === null) {
    return null;
  }
  return map.get(oldId) ?? null;
}

/**
 * Builds the full statement list for replacing all user tables. The list is
 * executed by a single dbBatch (one transaction) so a failure rolls everything
 * back. New primary keys are derived from the provided starting ids and all
 * references (meal slots, user foods, recipes, saved meals, plans) are remapped.
 */
export function buildImportStatements(
  backup: BackupFile,
  starts: ImportIdStarts,
  now: Date = new Date(),
): BatchStatement[] {
  const nowIso = now.toISOString();
  const data = backup.data;
  const statements: BatchStatement[] = [];
  const add = (sql: string, params: DbParam[] = []) => {
    statements.push({ sql, params });
  };

  // Delete dependants first, then the tables they reference. The seed foods
  // (source usda/off) and their servings are intentionally preserved.
  add("DELETE FROM grocery_items");
  add("DELETE FROM meal_plan_items");
  add("DELETE FROM meal_plans");
  add("DELETE FROM water_logs");
  add("DELETE FROM measurements");
  add("DELETE FROM weights");
  add("DELETE FROM diary_entries");
  add("DELETE FROM supplement_logs");
  add("DELETE FROM saved_meal_items");
  add("DELETE FROM saved_meals");
  add("DELETE FROM recipe_ingredients");
  add("DELETE FROM recipes");
  add("DELETE FROM food_servings WHERE food_id IN (SELECT id FROM foods WHERE source = 'user')");
  add("DELETE FROM foods WHERE source = 'user'");
  add("DELETE FROM goals");
  add("DELETE FROM profile");
  add(
    "DELETE FROM settings WHERE key NOT IN ('food_seed_version', 'food_seed_food_count', 'food_seed_meta')",
  );
  add("DELETE FROM meal_slots");

  const slots: ImportSlot[] =
    data.mealSlots.length > 0
      ? data.mealSlots.map((slot) => ({
          id: slot.id,
          key: slot.key,
          name: slot.name,
          sort_order: slot.sort_order,
          ...(slot.created_at !== undefined ? { created_at: slot.created_at } : {}),
        }))
      : DEFAULT_MEAL_SLOTS.map((slot, index) => ({
          id: index + 1,
          key: slot.key,
          name: slot.name,
          sort_order: slot.sort_order,
        }));

  const slotIdMap = new Map<number, number>();
  slots.forEach((slot, index) => {
    slotIdMap.set(slot.id, starts.mealSlots + index);
    add("INSERT INTO meal_slots (id, key, name, sort_order, created_at) VALUES (?, ?, ?, ?, ?)", [
      starts.mealSlots + index,
      slot.key,
      slot.name,
      slot.sort_order,
      slot.created_at ?? nowIso,
    ]);
  });

  const foodIdMap = new Map<number, number>();
  data.userFoods.forEach((food, index) => {
    const newId = starts.foods + index;
    foodIdMap.set(food.id, newId);
    const sourceId =
      food.source_id !== null && food.source_id.trim() !== "" ? food.source_id : `user-${food.id}`;
    add(
      `INSERT INTO foods (
        id, source, source_id, barcode, brand, name, name_original, aliases, category,
        kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sugars_100g,
        sodium_100g, salt_100g, source_license, source_updated_at, is_verified,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId,
        "user",
        sourceId,
        food.barcode,
        food.brand,
        food.name,
        food.name_original,
        food.aliases,
        food.category,
        food.kcal_100g,
        food.protein_100g,
        food.carbs_100g,
        food.fat_100g,
        food.fiber_100g,
        food.sugars_100g,
        food.sodium_100g,
        food.salt_100g,
        food.source_license,
        food.source_updated_at,
        food.is_verified,
        food.created_at ?? nowIso,
        food.updated_at ?? nowIso,
      ],
    );
    food.servings.forEach((serving) => {
      add(
        "INSERT INTO food_servings (food_id, label, grams, is_default, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [
          newId,
          serving.label,
          serving.grams,
          serving.is_default,
          serving.sort_order,
          serving.created_at ?? nowIso,
          serving.updated_at ?? nowIso,
        ],
      );
    });
  });

  const recipeIdMap = buildIdMap(data.recipes, starts.recipes);
  data.recipes.forEach((recipe, index) => {
    const newId = starts.recipes + index;
    add(
      "INSERT INTO recipes (id, name, description, servings_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      [
        newId,
        recipe.name,
        recipe.description,
        recipe.servings_count,
        recipe.created_at ?? nowIso,
        recipe.updated_at ?? nowIso,
      ],
    );
    recipe.ingredients.forEach((ingredient) => {
      add(
        "INSERT INTO recipe_ingredients (recipe_id, food_id, label, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          newId,
          mappedOrNull(foodIdMap, ingredient.food_id),
          ingredient.label,
          ingredient.grams,
          ingredient.kcal,
          ingredient.protein_g,
          ingredient.carbs_g,
          ingredient.fat_g,
          ingredient.fiber_g,
          ingredient.sort_order,
          ingredient.created_at ?? nowIso,
          ingredient.updated_at ?? nowIso,
        ],
      );
    });
  });

  const savedMealIdMap = buildIdMap(data.savedMeals, starts.savedMeals);
  data.savedMeals.forEach((meal, index) => {
    const newId = starts.savedMeals + index;
    add("INSERT INTO saved_meals (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)", [
      newId,
      meal.name,
      meal.created_at ?? nowIso,
      meal.updated_at ?? nowIso,
    ]);
    meal.items.forEach((item) => {
      add(
        "INSERT INTO saved_meal_items (saved_meal_id, item_type, food_id, recipe_id, label, servings, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          newId,
          item.item_type,
          mappedOrNull(foodIdMap, item.food_id),
          mappedOrNull(recipeIdMap, item.recipe_id),
          item.label,
          item.servings,
          item.grams,
          item.kcal,
          item.protein_g,
          item.carbs_g,
          item.fat_g,
          item.fiber_g,
          item.sort_order,
          item.created_at ?? nowIso,
          item.updated_at ?? nowIso,
        ],
      );
    });
  });

  data.diaryEntries.forEach((entry) => {
    add(
      `INSERT INTO diary_entries (
        date, meal_id, source_type, source_id, label, details, servings, grams, kcal,
        protein_g, carbs_g, fat_g, fiber_g, sugars_g, sodium_mg, logged_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.date,
        requireMapped(slotIdMap, entry.meal_id, "запис в дневника"),
        entry.source_type,
        entry.source_id,
        entry.label,
        entry.details,
        entry.servings,
        entry.grams,
        entry.kcal,
        entry.protein_g,
        entry.carbs_g,
        entry.fat_g,
        entry.fiber_g,
        entry.sugars_g,
        entry.sodium_mg,
        entry.logged_at ?? nowIso,
        entry.created_at ?? nowIso,
        entry.updated_at ?? nowIso,
      ],
    );
  });

  data.supplementLogs.forEach((log) => {
    add(
      "INSERT INTO supplement_logs (date, supplement_key, created_at, updated_at) VALUES (?, ?, ?, ?)",
      [log.date, log.supplement_key, log.created_at ?? nowIso, log.updated_at ?? nowIso],
    );
  });

  data.weights.forEach((weight) => {
    add(
      "INSERT INTO weights (date, weight_kg, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      [
        weight.date,
        weight.weight_kg,
        weight.note,
        weight.created_at ?? nowIso,
        weight.updated_at ?? nowIso,
      ],
    );
  });

  data.measurements.forEach((measurement) => {
    add(
      "INSERT INTO measurements (date, type, value_cm, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      [
        measurement.date,
        measurement.type,
        measurement.value_cm,
        measurement.created_at ?? nowIso,
        measurement.updated_at ?? nowIso,
      ],
    );
  });

  data.waterLogs.forEach((log) => {
    add("INSERT INTO water_logs (date, amount_ml, updated_at) VALUES (?, ?, ?)", [
      log.date,
      log.amount_ml,
      log.updated_at ?? nowIso,
    ]);
  });

  const planIdMap = buildIdMap(data.mealPlans, starts.mealPlans);
  data.mealPlans.forEach((plan, index) => {
    const newId = starts.mealPlans + index;
    add(
      "INSERT INTO meal_plans (id, name, start_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      [newId, plan.name, plan.start_date, plan.created_at ?? nowIso, plan.updated_at ?? nowIso],
    );
    plan.items.forEach((item) => {
      add(
        "INSERT INTO meal_plan_items (plan_id, date, meal_id, recipe_id, saved_meal_id, label, servings, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          newId,
          item.date,
          requireMapped(slotIdMap, item.meal_id, "позиция в седмичния план"),
          mappedOrNull(recipeIdMap, item.recipe_id),
          mappedOrNull(savedMealIdMap, item.saved_meal_id),
          item.label,
          item.servings,
          item.sort_order,
          item.created_at ?? nowIso,
          item.updated_at ?? nowIso,
        ],
      );
    });
  });

  data.groceryItems.forEach((item) => {
    add(
      "INSERT INTO grocery_items (plan_id, name, quantity, unit, checked, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        requireMapped(planIdMap, item.plan_id, "продукт в списъка за пазаруване"),
        item.name,
        item.quantity,
        item.unit,
        item.checked,
        item.created_at ?? nowIso,
        item.updated_at ?? nowIso,
      ],
    );
  });

  data.goals.forEach((goal) => {
    add(
      "INSERT INTO goals (effective_from, calories, protein_g, carbs_g, fat_g, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      [
        goal.effective_from,
        goal.calories,
        goal.protein_g,
        goal.carbs_g,
        goal.fat_g,
        goal.created_at ?? nowIso,
      ],
    );
  });

  const profile = data.profile[0];
  if (profile) {
    add(
      `INSERT INTO profile (
        id, display_name, age_years, sex, height_cm, activity_level, goal_type,
        target_weight_kg, weekly_rate_kg, water_goal_ml, onboarding_complete, created_at, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        profile.display_name,
        profile.age_years,
        profile.sex,
        profile.height_cm,
        profile.activity_level,
        profile.goal_type,
        profile.target_weight_kg,
        profile.weekly_rate_kg,
        profile.water_goal_ml,
        profile.onboarding_complete,
        profile.created_at ?? nowIso,
        profile.updated_at ?? nowIso,
      ],
    );
  }

  data.settings
    .filter((setting) => !SEED_SETTING_KEY_SET.has(setting.key))
    .forEach((setting) => {
      add("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)", [
        setting.key,
        setting.value,
        setting.updated_at ?? nowIso,
      ]);
    });

  if (statements.length > MAX_IMPORT_STATEMENTS) {
    throw new Error(
      `Резервното копие е твърде голямо за възстановяване наведнъж (${statements.length} заявки; максимум ${MAX_IMPORT_STATEMENTS}). Данните не са променени.`,
    );
  }

  return statements;
}

type SequenceTable = "meal_slots" | "foods" | "recipes" | "saved_meals" | "meal_plans";

async function nextIdFor(table: SequenceTable): Promise<number> {
  const sequenceRows = await dbQuery<{ seq: number | null }>(
    "SELECT seq FROM sqlite_sequence WHERE name = ?",
    [table],
  );
  const maxRows = await dbQuery<{ maxId: number | null }>(`SELECT MAX(id) AS maxId FROM ${table}`);
  const sequence = Number(sequenceRows[0]?.seq ?? 0);
  const maxId = Number(maxRows[0]?.maxId ?? 0);
  return Math.max(sequence, maxId) + 1;
}

function describeImportFailure(error: unknown): Error {
  const raw = error instanceof Error ? error.message : String(error);
  if (/UNIQUE constraint failed/i.test(raw)) {
    return new Error(
      "Възстановяването не успя: резервното копие съдържа дублиращи се записи. Промените са отменени.",
    );
  }
  if (/FOREIGN KEY constraint failed/i.test(raw)) {
    return new Error(
      "Възстановяването не успя: резервното копие съдържа препратка към липсващ запис. Промените са отменени.",
    );
  }
  if (/CHECK constraint failed/i.test(raw)) {
    return new Error(
      "Възстановяването не успя: резервното копие съдържа стойност извън допустимите граници. Промените са отменени.",
    );
  }
  return new Error(`Възстановяването не успя. Промените са отменени. (${raw})`);
}

export type ImportResult = {
  statementCount: number;
  summary: BackupSummaryItem[];
};

/**
 * Replaces all user tables with the content of a validated backup in one
 * dbBatch transaction. Seed foods (usda/off) and their seed settings survive.
 */
export async function importBackup(input: BackupFile): Promise<ImportResult> {
  const backup = validateBackup(input);
  await initializeDatabase();

  const [mealSlots, foods, recipes, savedMeals, mealPlans] = await Promise.all([
    nextIdFor("meal_slots"),
    nextIdFor("foods"),
    nextIdFor("recipes"),
    nextIdFor("saved_meals"),
    nextIdFor("meal_plans"),
  ]);

  const statements = buildImportStatements(backup, {
    mealSlots,
    foods,
    recipes,
    savedMeals,
    mealPlans,
  });

  try {
    await dbBatch(statements);
  } catch (error) {
    throw describeImportFailure(error);
  }

  return { statementCount: statements.length, summary: summarizeBackup(backup) };
}

export async function importBackupJson(text: string): Promise<ImportResult> {
  return importBackup(parseBackupJson(text));
}

/* -------------------------------------------------------------------------- */
/*                        Download and backup timestamps                      */
/* -------------------------------------------------------------------------- */

export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export async function recordBackupTime(now: Date = new Date()): Promise<void> {
  const nowIso = now.toISOString();
  await dbExecute(
    `INSERT INTO settings (key, value, updated_at) VALUES ('last_backup_at', ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [nowIso, nowIso],
  );
}

export async function getLastBackupAt(): Promise<string | null> {
  const rows = await dbQuery<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'last_backup_at'",
  );
  return rows[0]?.value ?? null;
}

/**
 * A reminder is needed when there is no usable backup timestamp or the last
 * backup is strictly older than `days` days.
 */
export function shouldRemindBackup(
  lastBackupAt: string | null | undefined,
  now: Date = new Date(),
  days = BACKUP_REMINDER_DAYS,
): boolean {
  if (!lastBackupAt) {
    return true;
  }
  const last = new Date(lastBackupAt);
  if (Number.isNaN(last.getTime())) {
    return true;
  }
  const elapsed = now.getTime() - last.getTime();
  return elapsed > days * 24 * 60 * 60 * 1_000;
}

/** Formats an ISO timestamp as ДД.ММ.ГГГГ ЧЧ:ММ in local time. */
export function formatBackupTimestamp(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return format(date, "dd.MM.yyyy HH:mm");
}

/** Creates and downloads a full JSON backup, then records the backup time. */
export async function downloadBackupJson(
  now: Date = new Date(),
): Promise<{ filename: string; backup: BackupFile }> {
  const backup = await createBackup(now);
  const filename = backupFileName(now);
  downloadText(filename, serializeBackup(backup), "application/json;charset=utf-8");
  await recordBackupTime(now);
  return { filename, backup };
}

/** Builds and downloads a CSV export, then records the backup time. */
export async function downloadCsv(kind: CsvExportKind, now: Date = new Date()): Promise<string> {
  const text = await buildCsvExport(kind);
  const filename = csvFileName(kind, now);
  downloadText(filename, text, "text/csv;charset=utf-8");
  await recordBackupTime(now);
  return filename;
}
