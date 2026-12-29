// @vitest-environment node

import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrations } from "../../db/migrations";
import { supplementToggleStatement } from "./supplementsApi";

function createDatabase(): DatabaseSync {
  const database = new DatabaseSync(":memory:");
  for (const migration of migrations) {
    database.exec(migration.sql);
  }
  return database;
}

describe("supplementToggleStatement", () => {
  it("отбелязва идемпотентно и премахва отметка за конкретен ден", () => {
    const database = createDatabase();
    const mark = supplementToggleStatement("2026-12-29", "creatine", true);
    const markAgain = supplementToggleStatement("2026-12-29", "creatine", true);
    database.prepare(mark.sql).run(...mark.params);
    database.prepare(markAgain.sql).run(...markAgain.params);

    expect(
      database
        .prepare("SELECT date, supplement_key FROM supplement_logs ORDER BY date, supplement_key")
        .all(),
    ).toEqual([{ date: "2026-12-29", supplement_key: "creatine" }]);

    const remove = supplementToggleStatement("2026-12-29", "creatine", false);
    database.prepare(remove.sql).run(...remove.params);
    expect(database.prepare("SELECT COUNT(*) AS count FROM supplement_logs").get()).toEqual({
      count: 0,
    });
    database.close();
  });
});
