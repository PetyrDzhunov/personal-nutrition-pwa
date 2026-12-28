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
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    dbQueryMock.mockReset();
    dbExecuteMock.mockReset();
    dbExecuteMock.mockResolvedValue({ changes: 1, lastInsertRowid: 2 });
    dbQueryMock.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM meal_slots")) {
        return [
          { id: 1, key: "breakfast", name: "Закуска", sort_order: 10, created_at: TIMESTAMP },
          { id: 2, key: "lunch", name: "Обяд", sort_order: 20, created_at: TIMESTAMP },
        ];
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
