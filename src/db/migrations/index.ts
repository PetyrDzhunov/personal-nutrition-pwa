import initialSql from "./001_initial.sql?raw";
import plannerSavedMealsSql from "./002_planner_saved_meals.sql?raw";
import supplementsSql from "./003_supplements.sql?raw";

export type Migration = {
  version: number;
  name: string;
  sql: string;
};

export const migrations: Migration[] = [
  {
    version: 1,
    name: "initial",
    sql: initialSql,
  },
  {
    version: 2,
    name: "planner_saved_meals",
    sql: plannerSavedMealsSql,
  },
  {
    version: 3,
    name: "supplements",
    sql: supplementsSql,
  },
];

export const latestSchemaVersion = migrations.reduce(
  (latest, migration) => Math.max(latest, migration.version),
  0,
);
