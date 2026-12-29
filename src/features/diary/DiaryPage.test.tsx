import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { todayIso } from "../../lib/dates";
import { DiaryPage } from "./DiaryPage";

const { dbQueryMock, dbExecuteMock } = vi.hoisted(() => ({
  dbQueryMock: vi.fn(),
  dbExecuteMock: vi.fn(),
}));

vi.mock("../../db/client", () => ({
  dbQuery: dbQueryMock,
  dbExecute: dbExecuteMock,
  dbBatch: vi.fn(),
  initializeDatabase: vi.fn(),
  exportDatabase: vi.fn(),
  importDatabase: vi.fn(),
  closeDatabaseConnection: vi.fn(),
}));

const TIMESTAMP = "2026-12-29T08:00:00.000Z";
const FREQUENT_FOOD_ROW = {
  id: 7,
  usage_count: 3,
  last_used_at: TIMESTAMP,
};

const FOOD_ROW = {
  id: 7,
  source: "user",
  source_id: null,
  barcode: null,
  brand: "Тест",
  name: "Мляко",
  name_original: null,
  aliases: null,
  category: null,
  kcal_100g: 64,
  protein_100g: 3.2,
  carbs_100g: 4.8,
  fat_100g: 3.5,
  fiber_100g: null,
  sugars_100g: 4.8,
  sodium_100g: 44,
  salt_100g: null,
  source_license: null,
  source_updated_at: null,
  is_verified: 0,
  created_at: TIMESTAMP,
  updated_at: TIMESTAMP,
};

function renderDiary() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <DiaryPage />
    </QueryClientProvider>,
  );
}

describe("DiaryPage", () => {
  let frequentRows: Array<typeof FOOD_ROW & typeof FREQUENT_FOOD_ROW>;
  let supplementRows: Array<{
    date: string;
    supplement_key: string;
    created_at: string;
    updated_at: string;
  }>;

  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    frequentRows = [{ ...FOOD_ROW, ...FREQUENT_FOOD_ROW }];
    supplementRows = [];
    dbQueryMock.mockReset();
    dbExecuteMock.mockReset();
    dbExecuteMock.mockImplementation(async (sql: string, params: unknown[] = []) => {
      if (
        sql.includes("INSERT INTO supplement_logs") &&
        typeof params[0] === "string" &&
        typeof params[1] === "string"
      ) {
        const date = params[0];
        const supplementKey = params[1];
        if (
          !supplementRows.some((row) => row.date === date && row.supplement_key === supplementKey)
        ) {
          supplementRows = [
            ...supplementRows,
            {
              date,
              supplement_key: supplementKey,
              created_at: TIMESTAMP,
              updated_at: TIMESTAMP,
            },
          ];
        }
      } else if (sql.includes("DELETE FROM supplement_logs")) {
        supplementRows = supplementRows.filter(
          (row) => !(row.date === params[0] && row.supplement_key === params[1]),
        );
      }
      return { changes: 1, lastInsertRowid: 2 };
    });
    dbQueryMock.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM meal_slots")) {
        return [
          { id: 1, key: "breakfast", name: "Закуска", sort_order: 10, created_at: TIMESTAMP },
          { id: 2, key: "lunch", name: "Обяд", sort_order: 20, created_at: TIMESTAMP },
        ];
      }
      if (sql.includes("JOIN foods")) {
        return frequentRows;
      }
      if (sql.includes("FROM supplement_logs")) {
        return supplementRows;
      }
      if (sql.includes("FROM diary_entries")) {
        return [
          {
            id: 1,
            date: todayIso(),
            meal_id: 1,
            source_type: "food",
            source_id: 10,
            label: "Овесени ядки",
            details: "Тест · 100 г",
            servings: 1,
            grams: 100,
            kcal: 370,
            protein_g: 13,
            carbs_g: 60,
            fat_g: 7,
            fiber_g: 10,
            sugars_g: null,
            sodium_mg: null,
            logged_at: TIMESTAMP,
            created_at: TIMESTAMP,
            updated_at: TIMESTAMP,
          },
        ];
      }
      if (sql.includes("FROM goals")) {
        return [
          {
            id: 1,
            effective_from: "2020-01-01",
            calories: 2000,
            protein_g: 120,
            carbs_g: 220,
            fat_g: 65,
            created_at: TIMESTAMP,
          },
        ];
      }
      if (sql.includes("FROM profile")) {
        return [
          {
            id: 1,
            display_name: "Иван",
            age_years: 30,
            sex: "male",
            height_cm: 180,
            activity_level: "moderate",
            goal_type: "maintain",
            target_weight_kg: 80,
            weekly_rate_kg: 0,
            water_goal_ml: 2000,
            onboarding_complete: 1,
            created_at: TIMESTAMP,
            updated_at: TIMESTAMP,
          },
        ];
      }
      if (sql.includes("FROM foods")) {
        return [FOOD_ROW];
      }
      if (sql.includes("FROM food_servings")) {
        return [];
      }
      return [];
    });
  });

  it("показва заглавието, храненията, записа и седмичната таблица", async () => {
    renderDiary();

    expect(
      screen.getByRole("heading", { level: 1, name: "Храненията, подредени" }),
    ).toBeInTheDocument();

    expect(await screen.findByRole("heading", { name: "Закуска" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Обяд" })).toBeInTheDocument();
    expect(screen.getByText("Овесени ядки")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Добави храна/ })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: /Quick Add/ })).toHaveLength(2);
    expect(screen.getAllByText("няма запис")).toHaveLength(6);
    expect(screen.getByRole("heading", { name: "Седмицата накратко" })).toBeInTheDocument();
  });

  it("добавя храна през диалога със snapshot за изчислените стойности", async () => {
    renderDiary();
    const meal = await screen.findByRole("region", { name: "Хранене: Закуска" });

    fireEvent.click(within(meal).getByRole("button", { name: "Добави храна" }));
    const dialog = await screen.findByRole("dialog", { name: "Добавяне към дневника" });

    expect(
      await within(dialog).findByRole("region", { name: "Често използвани храни" }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Използвана 3 пъти")).toBeInTheDocument();
    fireEvent.click(await within(dialog).findByRole("button", { name: /Мляко/ }));
    expect(await within(dialog).findByText("Запис за 100 г")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Добави в дневника" }));

    await waitFor(() => {
      expect(dbExecuteMock).toHaveBeenCalledTimes(1);
    });
    const [sql, params] = dbExecuteMock.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("INSERT INTO diary_entries");
    expect(params).toEqual([
      todayIso(),
      1,
      "food",
      7,
      "Мляко",
      "Тест · 100 г",
      1,
      100,
      64,
      3.2,
      4.8,
      3.5,
      null,
      4.8,
      44,
    ]);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("без история показва подсказка и търси в каталога", async () => {
    frequentRows = [];
    renderDiary();
    const meal = await screen.findByRole("region", { name: "Хранене: Закуска" });

    fireEvent.click(within(meal).getByRole("button", { name: "Добави храна" }));
    const dialog = await screen.findByRole("dialog", { name: "Добавяне към дневника" });

    expect(await within(dialog).findByText("Още няма използвани храни")).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Търсене на храна"), {
      target: { value: "Мляко" },
    });
    fireEvent.click(await within(dialog).findByRole("button", { name: /Мляко/ }));
    expect(await within(dialog).findByText("Запис за 100 г")).toBeInTheDocument();
    expect(within(dialog).queryByRole("region", { name: "Често използвани храни" })).toBeNull();
  });

  it("отбелязва и премахва дневна добавка за избраната дата", async () => {
    renderDiary();

    expect(await screen.findByRole("heading", { name: "Приети за деня" })).toBeInTheDocument();
    const creatine = await screen.findByRole("checkbox", { name: "Креатин" });
    expect(screen.getByRole("checkbox", { name: "Магнезий" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Витамин D3" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Омега 3" })).toBeInTheDocument();
    await waitFor(() => expect(creatine).not.toBeDisabled());
    expect(creatine).not.toBeChecked();

    fireEvent.click(creatine);
    await waitFor(() => expect(creatine).toBeChecked());
    expect(await screen.findByText("1 от 4")).toBeInTheDocument();
    const insertCall = dbExecuteMock.mock.calls.find(([sql]) =>
      String(sql).includes("INSERT INTO supplement_logs"),
    );
    expect(insertCall?.[0]).toContain("ON CONFLICT (date, supplement_key)");
    expect(insertCall?.[1]).toEqual([todayIso(), "creatine"]);

    await waitFor(() => expect(creatine).not.toBeDisabled());
    fireEvent.click(creatine);
    await waitFor(() => expect(creatine).not.toBeChecked());
    expect(await screen.findByText("0 от 4")).toBeInTheDocument();
    const deleteCall = dbExecuteMock.mock.calls.find(([sql]) =>
      String(sql).includes("DELETE FROM supplement_logs"),
    );
    expect(deleteCall?.[1]).toEqual([todayIso(), "creatine"]);
  });

  it("записва Quick Add с 0 за празните основни макроси и null за останалите", async () => {
    renderDiary();
    const meal = await screen.findByRole("region", { name: "Хранене: Закуска" });

    fireEvent.click(within(meal).getByRole("button", { name: "Quick Add" }));
    const dialog = await screen.findByRole("dialog", { name: "Бързо добавяне" });

    fireEvent.change(within(dialog).getByLabelText("Калории (kcal)"), {
      target: { value: "250" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Добави в дневника" }));

    await waitFor(() => {
      expect(dbExecuteMock).toHaveBeenCalledTimes(1);
    });
    const [sql, params] = dbExecuteMock.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("INSERT INTO diary_entries");
    expect(params).toEqual([
      todayIso(),
      1,
      "quick_add",
      null,
      "Бързо добавяне",
      null,
      1,
      null,
      250,
      0,
      0,
      0,
      null,
      null,
      null,
    ]);
  });
});
