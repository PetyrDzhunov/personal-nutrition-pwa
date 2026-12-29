// @vitest-environment node

import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrations } from "../../db/migrations";
import { frequentFoodsQuery } from "./frequentFoods";

function createDatabase(): DatabaseSync {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  for (const migration of migrations) {
    database.exec(migration.sql);
  }
  return database;
}

function insertFood(
  database: DatabaseSync,
  input: { source: "usda" | "off" | "user"; name: string; kcal: number },
): number {
  const result = database
    .prepare("INSERT INTO foods (source, source_id, name, kcal_100g) VALUES (?, ?, ?, ?)")
    .run(input.source, input.name, input.name, input.kcal);
  return Number(result.lastInsertRowid);
}

function logDiaryEntry(
  database: DatabaseSync,
  input: {
    sourceType?: "food" | "recipe" | "saved_meal" | "quick_add";
    sourceId: number | null;
    loggedAt: string;
  },
): void {
  database
    .prepare(
      `INSERT INTO diary_entries
        (date, meal_id, source_type, source_id, label, kcal, logged_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run("2026-12-01", 1, input.sourceType ?? "food", input.sourceId, "Запис", 100, input.loggedAt);
}

describe("frequentFoodsQuery", () => {
  it("подрежда по брой използвания, после по последно използване и зачита филтъра", () => {
    const database = createDatabase();
    const appleId = insertFood(database, { source: "usda", name: "Ябълка", kcal: 52 });
    const breadId = insertFood(database, { source: "off", name: "Хляб", kcal: 250 });
    const yogurtId = insertFood(database, { source: "user", name: "Кисело мляко", kcal: 64 });

    logDiaryEntry(database, { sourceId: appleId, loggedAt: "2026-12-01T08:00:00.000Z" });
    logDiaryEntry(database, { sourceId: breadId, loggedAt: "2026-12-02T08:00:00.000Z" });
    logDiaryEntry(database, { sourceId: appleId, loggedAt: "2026-12-05T08:00:00.000Z" });
    logDiaryEntry(database, { sourceId: breadId, loggedAt: "2026-12-06T08:00:00.000Z" });
    logDiaryEntry(database, { sourceId: yogurtId, loggedAt: "2026-12-07T08:00:00.000Z" });

    // Други типове записи и липсващи храни не трябва да влизат в класацията.
    logDiaryEntry(database, {
      sourceType: "recipe",
      sourceId: appleId,
      loggedAt: "2026-12-08T08:00:00.000Z",
    });
    logDiaryEntry(database, {
      sourceType: "quick_add",
      sourceId: null,
      loggedAt: "2026-12-09T08:00:00.000Z",
    });
    logDiaryEntry(database, { sourceId: 9999, loggedAt: "2026-12-09T08:00:00.000Z" });

    const all = frequentFoodsQuery({ limit: 2 });
    const rows = database.prepare(all.sql).all(...all.params) as Array<
      Record<string, string | number | null>
    >;
    expect(rows.map((row) => row.name)).toEqual(["Хляб", "Ябълка"]);
    expect(rows[0]?.usage_count).toBe(2);
    expect(rows[0]?.last_used_at).toBe("2026-12-06T08:00:00.000Z");

    const offOnly = frequentFoodsQuery({ source: "off" });
    const offRows = database.prepare(offOnly.sql).all(...offOnly.params) as Array<
      Record<string, string | number | null>
    >;
    expect(offRows.map((row) => row.name)).toEqual(["Хляб"]);

    database.close();
  });
});
