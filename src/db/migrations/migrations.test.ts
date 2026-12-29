// @vitest-environment node

import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { latestSchemaVersion, migrations } from ".";

function createDatabase(): DatabaseSync {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  for (const migration of migrations) {
    database.exec(migration.sql);
  }
  return database;
}

describe("initial schema", () => {
  it("creates the core tables and seeds meal slots", () => {
    const database = createDatabase();
    const tables = database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => String(row.name));

    expect(tables).toEqual(
      expect.arrayContaining([
        "diary_entries",
        "foods",
        "foods_fts",
        "goals",
        "meal_slots",
        "recipe_ingredients",
        "recipes",
        "supplement_logs",
        "water_logs",
        "weights",
      ]),
    );
    const meals = database.prepare("SELECT key, name FROM meal_slots ORDER BY sort_order").all();
    expect(meals).toEqual([
      { key: "breakfast", name: "Закуска" },
      { key: "lunch", name: "Обяд" },
      { key: "dinner", name: "Вечеря" },
      { key: "snack", name: "Междинно" },
    ]);
    database.close();
  });

  it("keeps the FTS index in sync with foods", () => {
    const database = createDatabase();
    database
      .prepare(
        "INSERT INTO foods (source, source_id, name, brand, kcal_100g) VALUES (?, ?, ?, ?, ?)",
      )
      .run("user", "test-1", "Ябълка", "Тест", 52);

    const found = database
      .prepare("SELECT rowid FROM foods_fts WHERE foods_fts MATCH ?")
      .all("яб*");
    expect(found).toHaveLength(1);

    database.prepare("UPDATE foods SET name = ? WHERE source_id = ?").run("Круша", "test-1");
    expect(
      database.prepare("SELECT rowid FROM foods_fts WHERE foods_fts MATCH ?").all("яб*"),
    ).toHaveLength(0);
    expect(
      database.prepare("SELECT rowid FROM foods_fts WHERE foods_fts MATCH ?").all("круш*"),
    ).toHaveLength(1);
    database.close();
  });

  it("rejects a food with negative calories", () => {
    const database = createDatabase();
    expect(() =>
      database
        .prepare("INSERT INTO foods (source, name, kcal_100g) VALUES (?, ?, ?)")
        .run("user", "Невалидна", -1),
    ).toThrow();
    database.close();
  });

  it("has a latest schema version", () => {
    expect(latestSchemaVersion).toBeGreaterThanOrEqual(1);
  });

  it("stores one supplement check per date and supplement", () => {
    const database = createDatabase();
    database
      .prepare("INSERT INTO supplement_logs (date, supplement_key) VALUES (?, ?)")
      .run("2026-12-29", "creatine");
    expect(() =>
      database
        .prepare("INSERT INTO supplement_logs (date, supplement_key) VALUES (?, ?)")
        .run("2026-12-29", "creatine"),
    ).toThrow();
    expect(() =>
      database
        .prepare("INSERT INTO supplement_logs (date, supplement_key) VALUES (?, ?)")
        .run("2026-12-29", "unknown"),
    ).toThrow();
    database
      .prepare("INSERT INTO supplement_logs (date, supplement_key) VALUES (?, ?)")
      .run("2026-12-29", "vitamin_d3");
    database
      .prepare("INSERT INTO supplement_logs (date, supplement_key) VALUES (?, ?)")
      .run("2026-12-30", "creatine");
    expect(database.prepare("SELECT COUNT(*) AS count FROM supplement_logs").get()).toEqual({
      count: 3,
    });
    database.close();
  });
});
