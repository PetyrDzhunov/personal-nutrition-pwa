import { describe, expect, it } from "vitest";
import type { FoodRow, MeasurementRow } from "../db/models";
import type { DiaryCsvRow } from "./backup";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type BackupFile,
  backupFileName,
  buildDiaryCsv,
  buildFoodsCsv,
  buildImportStatements,
  buildMeasurementsCsv,
  csvEscape,
  csvFileName,
  formatBackupError,
  formatBackupTimestamp,
  parseBackupJson,
  rowsToCsv,
  serializeBackup,
  shouldRemindBackup,
  summarizeBackup,
  validateBackup,
} from "./backup";

/** Minimal RFC 4180 parser used only to verify the roundtrip in tests. */
function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\r" && source[index + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      index += 1;
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const FIXED_NOW = new Date("2026-12-29T10:15:00.000Z");
const NOW_ISO = FIXED_NOW.toISOString();

function makeDiaryRow(overrides: Partial<DiaryCsvRow> = {}): DiaryCsvRow {
  return {
    id: 1,
    date: "2026-12-28",
    meal_id: 1,
    source_type: "food",
    source_id: 42,
    label: 'Ябълка, "червена"',
    details: null,
    servings: 1,
    grams: 150,
    kcal: 78,
    protein_g: 0.5,
    carbs_g: 20.7,
    fat_g: 0.3,
    fiber_g: 3.6,
    sugars_g: 15.4,
    sodium_mg: 1.5,
    logged_at: NOW_ISO,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    meal_name: "Закуска",
    ...overrides,
  };
}

function makeFoodRow(overrides: Partial<FoodRow> = {}): FoodRow {
  return {
    id: 5,
    source: "user",
    source_id: null,
    barcode: null,
    brand: 'Марка, "тест"',
    name: "Домашна мюсли\nс мед",
    name_original: null,
    aliases: null,
    category: null,
    kcal_100g: 350,
    protein_100g: 10,
    carbs_100g: 60,
    fat_100g: 8,
    fiber_100g: null,
    sugars_100g: null,
    sodium_100g: null,
    salt_100g: null,
    source_license: null,
    source_updated_at: null,
    is_verified: 1,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-02T00:00:00.000Z",
    ...overrides,
  };
}

function makeMeasurementRow(overrides: Partial<MeasurementRow> = {}): MeasurementRow {
  return {
    id: 3,
    date: "2026-12-28",
    type: "waist",
    value_cm: 80.5,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    ...overrides,
  };
}

function makeRichBackup(): BackupFile {
  return validateBackup({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    schemaVersion: 1,
    appVersion: "0.1.0",
    exportedAt: NOW_ISO,
    data: {
      profile: [
        {
          id: 1,
          display_name: "Ани",
          age_years: 30,
          sex: "female",
          height_cm: 165,
          activity_level: "light",
          goal_type: "lose",
          target_weight_kg: 65,
          weekly_rate_kg: 0.5,
          water_goal_ml: 2000,
          onboarding_complete: 1,
          created_at: "2026-01-01T00:00:00.000Z",
          updated_at: "2026-01-02T00:00:00.000Z",
        },
      ],
      goals: [
        {
          effective_from: "2026-12-01",
          calories: 1900,
          protein_g: 120,
          carbs_g: 200,
          fat_g: 65,
          created_at: "2026-12-01T00:00:00.000Z",
        },
        {
          effective_from: "2026-12-20",
          calories: 1800,
          protein_g: 140,
          carbs_g: 180,
          fat_g: 55,
          created_at: "2026-12-20T00:00:00.000Z",
        },
      ],
      settings: [
        { key: "theme", value: "light", updated_at: NOW_ISO },
        { key: "food_seed_version", value: "old-seed" },
        { key: "last_backup_at", value: "2026-12-28T09:00:00.000Z" },
      ],
      mealSlots: [
        { id: 10, key: "breakfast", name: "Закуска", sort_order: 10 },
        { id: 20, key: "lunch", name: "Обяд", sort_order: 20 },
      ],
      userFoods: [
        {
          id: 100,
          source: "user",
          name: "Домашно",
          kcal_100g: 120,
          protein_100g: 5,
          carbs_100g: 15,
          fat_100g: 4,
          servings: [{ food_id: 100, label: "порция", grams: 50, is_default: 1, sort_order: 1 }],
        },
      ],
      recipes: [
        {
          id: 7,
          name: "Рецепта",
          servings_count: 2,
          ingredients: [
            { recipe_id: 7, food_id: 100, label: "Домашно", grams: 100, kcal: 120 },
            { recipe_id: 7, food_id: 555, label: "USDA ябълка", grams: 50, kcal: 26 },
          ],
        },
      ],
      savedMeals: [
        {
          id: 3,
          name: "Ястие",
          items: [
            {
              saved_meal_id: 3,
              item_type: "food",
              food_id: 100,
              label: "Домашно",
              servings: 1,
              kcal: 120,
            },
            {
              saved_meal_id: 3,
              item_type: "recipe",
              recipe_id: 7,
              label: "Рецепта",
              servings: 1,
              kcal: 240,
            },
            {
              saved_meal_id: 3,
              item_type: "food",
              food_id: 555,
              label: "USDA ябълка",
              servings: 1,
              kcal: 26,
            },
          ],
        },
      ],
      diaryEntries: [
        {
          date: "2026-12-28",
          meal_id: 10,
          source_type: "food",
          source_id: 100,
          label: "Обяд",
          servings: 1,
          grams: 150,
          kcal: 300,
          protein_g: 12,
          carbs_g: 30,
          fat_g: 14,
        },
        {
          date: "2026-12-28",
          meal_id: 20,
          source_type: "quick_add",
          label: "Бързо",
          servings: 1,
          kcal: 100,
        },
      ],
      supplementLogs: [
        { date: "2026-12-28", supplement_key: "creatine" },
        { date: "2026-12-28", supplement_key: "vitamin_d3" },
      ],
      weights: [{ date: "2026-12-28", weight_kg: 70.5, note: "сутрин" }],
      measurements: [
        { date: "2026-12-28", type: "waist", value_cm: 80.5 },
        { date: "2026-12-28", type: "hips", value_cm: 95 },
      ],
      waterLogs: [{ date: "2026-12-28", amount_ml: 1500 }],
      mealPlans: [
        {
          id: 4,
          name: "План",
          start_date: "2026-12-28",
          items: [
            {
              plan_id: 4,
              date: "2026-12-28",
              meal_id: 20,
              recipe_id: 7,
              saved_meal_id: 3,
              label: "План обяд",
              servings: 1,
            },
          ],
        },
      ],
      groceryItems: [{ plan_id: 4, name: "Ябълки", quantity: 2, unit: "кг", checked: 1 }],
    },
  });
}

function sqlStatementsStarting(
  statements: ReturnType<typeof buildImportStatements>,
  prefix: string,
) {
  return statements.filter((statement) => statement.sql.startsWith(prefix));
}

describe("CSV escaping", () => {
  it("quotes commas, quotes and line breaks according to RFC 4180", () => {
    expect(csvEscape("simple")).toBe("simple");
    expect(csvEscape("a,b")).toBe('"a,b"');
    expect(csvEscape('a"b')).toBe('"a""b"');
    expect(csvEscape("line1\nline2")).toBe('"line1\nline2"');
    expect(csvEscape("line1\r\nline2")).toBe('"line1\r\nline2"');
    expect(csvEscape('a,b "c"\nd')).toBe('"a,b ""c""\nd"');
    expect(csvEscape(null)).toBe("");
    expect(csvEscape(undefined)).toBe("");
    expect(csvEscape(1.5)).toBe("1.5");
    expect(csvEscape(0)).toBe("0");
  });

  it("writes a UTF-8 BOM, CRLF row endings and a trailing CRLF", () => {
    const csv = rowsToCsv([
      ["Име", "Бележка"],
      ["Ябълка", "1"],
    ]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csv.slice(1)).toBe("Име,Бележка\r\nЯбълка,1\r\n");
    expect(csv).not.toContain("Име,Бележка\n");
    expect(rowsToCsv([["a,b"]], { bom: false })).toBe('"a,b"\r\n');
  });

  it("roundtrips quotes, commas, CRLF, newlines and Cyrillic through a parser", () => {
    const source = [
      ["Име", "Бележка", "Калории"],
      ["Ябълка, червена", 'Той каза "да"', "52.5"],
      ["Нов\nред", "ред1\r\nред2", ""],
      ['"начало', 'край"', "  интервал  "],
    ];
    const parsed = parseCsv(rowsToCsv(source));
    expect(parsed).toEqual(source);
  });
});

describe("CSV export builders", () => {
  it("builds the diary CSV with a row per entry and Bulgarian headers", () => {
    const csv = buildDiaryCsv([
      makeDiaryRow(),
      makeDiaryRow({ id: 2, meal_name: "Обяд", source_type: "quick_add", label: "Бързо" }),
    ]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const rows = parseCsv(csv);
    expect(rows[0]).toEqual([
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
    ]);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual([
      "28.12.2026",
      "Закуска",
      'Ябълка, "червена"',
      "Храна",
      "1",
      "150",
      "78",
      "0.5",
      "20.7",
      "0.3",
      "3.6",
      "15.4",
      "1.5",
    ]);
    expect(rows[2]?.[3]).toBe("Бързо добавяне");
  });

  it("builds the foods CSV with all food fields and empty cells for null", () => {
    const csv = buildFoodsCsv([makeFoodRow()]);
    const rows = parseCsv(csv);
    expect(rows[0]).toHaveLength(22);
    expect(rows[1]).toHaveLength(22);
    expect(rows[1]?.[0]).toBe("5");
    expect(rows[1]?.[1]).toBe("Собствена храна");
    expect(rows[1]?.[4]).toBe('Марка, "тест"');
    expect(rows[1]?.[5]).toBe("Домашна мюсли\nс мед");
    expect(rows[1]?.[8]).toBe("");
    expect(rows[1]?.[9]).toBe("350");
    expect(rows[1]?.[13]).toBe("");
    expect(rows[1]?.[19]).toBe("1");
    expect(rows[1]?.[20]).toBe("2026-01-01T00:00:00.000Z");
  });

  it("builds the measurements CSV with human labels", () => {
    const parsed = parseCsv(buildMeasurementsCsv([makeMeasurementRow()]));
    expect(parsed[0]).toEqual(["Дата", "Вид", "Стойност (см)"]);
    expect(parsed[1]).toEqual(["28.12.2026", "Талия", "80.5"]);
  });

  it("names files with the local ISO date", () => {
    const date = new Date(2026, 11, 29, 12);
    expect(backupFileName(date)).toBe("nutrition-backup-2026-12-29.json");
    expect(csvFileName("diary", date)).toBe("diary-2026-12-29.csv");
    expect(csvFileName("foods", date)).toBe("user-foods-2026-12-29.csv");
    expect(csvFileName("measurements", date)).toBe("measurements-2026-12-29.csv");
  });
});

describe("backup JSON validation", () => {
  const minimal = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    schemaVersion: 1,
    exportedAt: NOW_ISO,
  };

  it("accepts missing sections as empty arrays and defaults appVersion", () => {
    const parsed = validateBackup({ ...minimal, data: {} });
    expect(parsed.data).toEqual({
      profile: [],
      goals: [],
      settings: [],
      mealSlots: [],
      userFoods: [],
      recipes: [],
      savedMeals: [],
      diaryEntries: [],
      supplementLogs: [],
      weights: [],
      measurements: [],
      waterLogs: [],
      mealPlans: [],
      groceryItems: [],
    });
    expect(parsed.appVersion).toBe("unknown");

    const withoutData = validateBackup(minimal);
    expect(withoutData.data.diaryEntries).toEqual([]);
    expect(withoutData.data.mealPlans).toEqual([]);
  });

  it("roundtrips through serialize/parse and keeps snapshot fields", () => {
    const backup = makeRichBackup();
    const parsed = parseBackupJson(serializeBackup(backup));
    expect(parsed).toEqual(backup);
    expect(parsed.data.diaryEntries[0]?.kcal).toBe(300);
    expect(parsed.data.diaryEntries[0]?.protein_g).toBe(12);
    expect(parsed.data.recipes[0]?.ingredients).toHaveLength(2);
    expect(parsed.data.userFoods[0]?.servings[0]?.grams).toBe(50);
    expect(parsed.data.mealSlots.map((slot) => slot.key)).toEqual(["breakfast", "lunch"]);
  });

  it("summarises record counts per section", () => {
    const summary = summarizeBackup(makeRichBackup());
    const count = (key: string) => summary.find((item) => item.key === key)?.count;
    expect(count("profile")).toBe(1);
    expect(count("goals")).toBe(2);
    expect(count("settings")).toBe(3);
    expect(count("mealSlots")).toBe(2);
    expect(count("userFoods")).toBe(1);
    expect(count("recipes")).toBe(1);
    expect(count("savedMeals")).toBe(1);
    expect(count("diaryEntries")).toBe(2);
    expect(count("supplementLogs")).toBe(2);
    expect(count("weights")).toBe(1);
    expect(count("measurements")).toBe(2);
    expect(count("waterLogs")).toBe(1);
    expect(count("mealPlans")).toBe(1);
    expect(count("groceryItems")).toBe(1);
    expect(summary.find((item) => item.key === "mealPlans")?.detail).toBe("1 позиции");
  });

  it("rejects a wrong format with a Bulgarian message", () => {
    let error: unknown;
    try {
      validateBackup({ ...minimal, format: "something-else", data: {} });
    } catch (caught) {
      error = caught;
    }
    expect(formatBackupError(error)).toContain("не е резервно копие");
  });

  it("rejects backups from newer format or schema versions", () => {
    expect(() => validateBackup({ ...minimal, version: BACKUP_VERSION + 1, data: {} })).toThrow();
    expect(() => validateBackup({ ...minimal, schemaVersion: 999, data: {} })).toThrow();
    let error: unknown;
    try {
      validateBackup({ ...minimal, schemaVersion: 999, data: {} });
    } catch (caught) {
      error = caught;
    }
    expect(formatBackupError(error)).toContain("по-нова версия на схемата");
  });

  it("rejects seed foods in the userFoods section", () => {
    const result = () =>
      validateBackup({
        ...minimal,
        data: {
          userFoods: [{ id: 1, source: "usda", name: "Ябълка", kcal_100g: 52 }],
        },
      });
    expect(result).toThrow();
    let error: unknown;
    try {
      result();
    } catch (caught) {
      error = caught;
    }
    expect(formatBackupError(error)).toContain("само собствени храни");
  });

  it("rejects malformed JSON with a Bulgarian message", () => {
    expect(() => parseBackupJson("{ not json")).toThrow("не е валиден JSON");
  });

  it("rejects unknown supplement keys", () => {
    expect(() =>
      validateBackup({
        ...minimal,
        data: {
          supplementLogs: [{ date: "2026-12-28", supplement_key: "unknown" }],
        },
      }),
    ).toThrow();
  });

  it("reports invalid row values", () => {
    expect(() =>
      validateBackup({
        ...minimal,
        data: { goals: [{ effective_from: "29.12.2026", calories: 0 }] },
      }),
    ).toThrow();
  });
});

describe("shouldRemindBackup", () => {
  const now = new Date("2026-12-29T10:00:00.000Z");

  it("reminds when there is no backup or the timestamp is invalid", () => {
    expect(shouldRemindBackup(null, now)).toBe(true);
    expect(shouldRemindBackup(undefined, now)).toBe(true);
    expect(shouldRemindBackup("", now)).toBe(true);
    expect(shouldRemindBackup("not-a-date", now)).toBe(true);
  });

  it("does not remind for a fresh backup and does not treat a future date as old", () => {
    expect(shouldRemindBackup(new Date(now.getTime() - 3 * 86_400_000).toISOString(), now)).toBe(
      false,
    );
    expect(shouldRemindBackup(new Date(now.getTime() + 86_400_000).toISOString(), now)).toBe(false);
  });

  it("reminds only after strictly more than 7 days by default", () => {
    const exactlySeven = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    const older = new Date(now.getTime() - 7 * 86_400_000 - 1).toISOString();
    expect(shouldRemindBackup(exactlySeven, now)).toBe(false);
    expect(shouldRemindBackup(older, now)).toBe(true);
    expect(shouldRemindBackup(new Date(now.getTime() - 8 * 86_400_000).toISOString(), now)).toBe(
      true,
    );
  });

  it("honours a custom day threshold", () => {
    expect(shouldRemindBackup(new Date(now.getTime() - 4 * 86_400_000).toISOString(), now, 3)).toBe(
      true,
    );
    expect(shouldRemindBackup(new Date(now.getTime() - 2 * 86_400_000).toISOString(), now, 3)).toBe(
      false,
    );
  });
});

describe("formatBackupTimestamp", () => {
  it("formats in local time and handles missing values", () => {
    const date = new Date(2026, 11, 29, 14, 5);
    expect(formatBackupTimestamp(date.toISOString())).toBe("29.12.2026 14:05");
    expect(formatBackupTimestamp(null)).toBe("—");
    expect(formatBackupTimestamp("invalid")).toBe("—");
  });
});

describe("buildImportStatements", () => {
  const starts = { mealSlots: 50, foods: 500, recipes: 60, savedMeals: 70, mealPlans: 80 };

  it("clears dependants before the tables they reference", () => {
    const statements = buildImportStatements(makeRichBackup(), starts, FIXED_NOW);
    const indexOfDelete = (table: string) =>
      statements.findIndex((statement) => statement.sql === `DELETE FROM ${table}`);
    expect(statements[0]?.sql).toBe("DELETE FROM grocery_items");
    expect(indexOfDelete("grocery_items")).toBeLessThan(indexOfDelete("meal_plans"));
    expect(indexOfDelete("meal_plan_items")).toBeLessThan(indexOfDelete("meal_plans"));
    expect(indexOfDelete("diary_entries")).toBeLessThan(indexOfDelete("meal_slots"));
    expect(statements.some((statement) => statement.sql === "DELETE FROM supplement_logs")).toBe(
      true,
    );
    expect(indexOfDelete("meal_plan_items")).toBeLessThan(indexOfDelete("meal_slots"));
    expect(indexOfDelete("saved_meal_items")).toBeLessThan(indexOfDelete("saved_meals"));
    expect(indexOfDelete("recipe_ingredients")).toBeLessThan(indexOfDelete("recipes"));
    expect(indexOfDelete("saved_meals")).toBeLessThan(indexOfDelete("recipes"));
    expect(
      statements.some((statement) => statement.sql === "DELETE FROM foods WHERE source = 'user'"),
    ).toBe(true);
    expect(
      statements.some((statement) =>
        statement.sql.includes(
          "DELETE FROM settings WHERE key NOT IN ('food_seed_version', 'food_seed_food_count', 'food_seed_meta')",
        ),
      ),
    ).toBe(true);
  });

  it("inserts entities with new ids and remaps every reference", () => {
    const statements = buildImportStatements(makeRichBackup(), starts, FIXED_NOW);

    const slotInserts = sqlStatementsStarting(statements, "INSERT INTO meal_slots");
    expect(slotInserts.map((statement) => statement.params?.[0])).toEqual([50, 51]);
    expect(slotInserts.map((statement) => statement.params?.[1])).toEqual(["breakfast", "lunch"]);

    const foodInserts = sqlStatementsStarting(statements, "INSERT INTO foods");
    expect(foodInserts).toHaveLength(1);
    expect(foodInserts[0]?.params?.[0]).toBe(500);
    expect(foodInserts[0]?.params?.[1]).toBe("user");
    expect(foodInserts[0]?.params?.[2]).toBe("user-100");

    const servingInserts = sqlStatementsStarting(statements, "INSERT INTO food_servings");
    expect(servingInserts[0]?.params?.[0]).toBe(500);

    const recipeInserts = sqlStatementsStarting(statements, "INSERT INTO recipes");
    expect(recipeInserts[0]?.params?.[0]).toBe(60);
    const ingredientInserts = sqlStatementsStarting(statements, "INSERT INTO recipe_ingredients");
    expect(ingredientInserts).toHaveLength(2);
    expect(ingredientInserts[0]?.params?.[0]).toBe(60);
    expect(ingredientInserts[0]?.params?.[1]).toBe(500);
    expect(ingredientInserts[1]?.params?.[1]).toBeNull();

    const savedMealInserts = sqlStatementsStarting(statements, "INSERT INTO saved_meals");
    expect(savedMealInserts[0]?.params?.[0]).toBe(70);
    const savedMealItemInserts = sqlStatementsStarting(statements, "INSERT INTO saved_meal_items");
    expect(savedMealItemInserts[0]?.params?.[0]).toBe(70);
    expect(savedMealItemInserts[0]?.params?.[2]).toBe(500);
    expect(savedMealItemInserts[1]?.params?.[3]).toBe(60);
    expect(savedMealItemInserts[2]?.params?.[2]).toBeNull();

    const diaryInserts = sqlStatementsStarting(statements, "INSERT INTO diary_entries");
    expect(diaryInserts).toHaveLength(2);
    expect(diaryInserts[0]?.params?.[1]).toBe(50);
    expect(diaryInserts[0]?.params?.[3]).toBe(100);
    expect(diaryInserts[1]?.params?.[1]).toBe(51);

    const supplementInserts = sqlStatementsStarting(statements, "INSERT INTO supplement_logs");
    expect(supplementInserts).toHaveLength(2);
    expect(supplementInserts.map((statement) => statement.params?.[1])).toEqual([
      "creatine",
      "vitamin_d3",
    ]);

    const planInserts = sqlStatementsStarting(statements, "INSERT INTO meal_plans");
    expect(planInserts[0]?.params?.[0]).toBe(80);
    const planItemInserts = sqlStatementsStarting(statements, "INSERT INTO meal_plan_items");
    expect(planItemInserts[0]?.params?.[0]).toBe(80);
    expect(planItemInserts[0]?.params?.[2]).toBe(51);
    expect(planItemInserts[0]?.params?.[3]).toBe(60);
    expect(planItemInserts[0]?.params?.[4]).toBe(70);

    const groceryInserts = sqlStatementsStarting(statements, "INSERT INTO grocery_items");
    expect(groceryInserts[0]?.params?.[0]).toBe(80);

    const goalInserts = sqlStatementsStarting(statements, "INSERT INTO goals");
    expect(goalInserts.map((statement) => statement.params?.[0])).toEqual([
      "2026-12-01",
      "2026-12-20",
    ]);

    const profileInserts = sqlStatementsStarting(statements, "INSERT INTO profile");
    expect(profileInserts).toHaveLength(1);
    expect(profileInserts[0]?.params?.[0]).toBe("Ани");
    expect(profileInserts[0]?.params?.[9]).toBe(1);
  });

  it("restores only user settings and preserves seed settings", () => {
    const statements = buildImportStatements(makeRichBackup(), starts, FIXED_NOW);
    const settingInserts = sqlStatementsStarting(statements, "INSERT INTO settings");
    expect(settingInserts.map((statement) => statement.params?.[0])).toEqual([
      "theme",
      "last_backup_at",
    ]);
  });

  it("falls back to default meal slots when the backup has none", () => {
    const backup = validateBackup({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      schemaVersion: 1,
      exportedAt: NOW_ISO,
      data: {
        diaryEntries: [
          {
            date: "2026-12-28",
            meal_id: 1,
            source_type: "quick_add",
            label: "Бързо",
            servings: 1,
            kcal: 100,
          },
        ],
      },
    });
    const statements = buildImportStatements(backup, starts, FIXED_NOW);
    const slotInserts = sqlStatementsStarting(statements, "INSERT INTO meal_slots");
    expect(slotInserts).toHaveLength(4);
    expect(slotInserts.map((statement) => statement.params?.[1])).toEqual([
      "breakfast",
      "lunch",
      "dinner",
      "snack",
    ]);
    const diaryInsert = sqlStatementsStarting(statements, "INSERT INTO diary_entries")[0];
    expect(diaryInsert?.params?.[1]).toBe(50);
  });

  it("rejects references to a missing meal slot before touching the database", () => {
    const backup = validateBackup({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      schemaVersion: 1,
      exportedAt: NOW_ISO,
      data: {
        mealSlots: [{ id: 10, key: "breakfast", name: "Закуска", sort_order: 10 }],
        diaryEntries: [
          {
            date: "2026-12-28",
            meal_id: 999,
            source_type: "quick_add",
            label: "Бързо",
            servings: 1,
            kcal: 100,
          },
        ],
      },
    });
    expect(() => buildImportStatements(backup, starts, FIXED_NOW)).toThrow(
      /непознат идентификатор/,
    );
  });
});
