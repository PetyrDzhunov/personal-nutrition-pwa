import { describe, expect, it } from "vitest";
import type {
  DiaryEntryRow,
  FoodRow,
  RecipeIngredientRow,
  RecipeRow,
  SavedMealItemRow,
  SavedMealRow,
} from "../../db/models";
import { nutrientsForGrams } from "../../lib/nutrition";
import {
  buildFoodEntry,
  buildRecipeEntry,
  buildSavedMealEntry,
  EMPTY_DAY_TOTALS,
  entrySnapshot,
  errorMessage,
  formatAmount,
  isValidIsoDate,
  parseOptionalNonNegative,
  parseRequiredNonNegative,
  per100FromFood,
  quantityEdit,
  quickAddSnapshot,
  recipePerServing,
  savedMealTotals,
  totalsFromEntries,
  weeklyTotals,
} from "./logic";

const TIMESTAMP = "2026-12-29T08:00:00.000Z";

function makeEntry(overrides: Partial<DiaryEntryRow> = {}): DiaryEntryRow {
  return {
    id: 1,
    date: "2026-12-29",
    meal_id: 1,
    source_type: "food",
    source_id: 10,
    label: "Овесени ядки",
    details: null,
    servings: 1,
    grams: 100,
    kcal: 370,
    protein_g: 13,
    carbs_g: 60,
    fat_g: 7,
    fiber_g: 10,
    sugars_g: 1,
    sodium_mg: 6,
    logged_at: TIMESTAMP,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function makeFood(overrides: Partial<FoodRow> = {}): FoodRow {
  return {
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
    ...overrides,
  };
}

function makeRecipe(overrides: Partial<RecipeRow> = {}): RecipeRow {
  return {
    id: 3,
    name: "Супа",
    description: null,
    servings_count: 4,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function makeIngredient(overrides: Partial<RecipeIngredientRow> = {}): RecipeIngredientRow {
  return {
    id: 1,
    recipe_id: 3,
    food_id: null,
    label: "Съставка",
    grams: 100,
    kcal: 400,
    protein_g: 20,
    carbs_g: 40,
    fat_g: 10,
    fiber_g: 8,
    sort_order: 0,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function makeSavedMeal(overrides: Partial<SavedMealRow> = {}): SavedMealRow {
  return {
    id: 5,
    name: "Комбо",
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function makeSavedItem(overrides: Partial<SavedMealItemRow> = {}): SavedMealItemRow {
  return {
    id: 1,
    saved_meal_id: 5,
    item_type: "food",
    food_id: 7,
    recipe_id: null,
    label: "Храна",
    servings: 1,
    grams: 100,
    kcal: 300,
    protein_g: 20,
    carbs_g: 30,
    fat_g: 10,
    fiber_g: 4,
    sort_order: 0,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

describe("дневни сборове", () => {
  it("сумира калории и макроси, без да превръща липсващите стойности в 0", () => {
    const totals = totalsFromEntries([
      makeEntry(),
      makeEntry({
        id: 2,
        kcal: 100,
        protein_g: 5,
        carbs_g: 10,
        fat_g: 2,
        fiber_g: null,
        sugars_g: null,
        sodium_mg: 200,
      }),
    ]);

    expect(totals).toEqual({
      kcal: 470,
      protein_g: 18,
      carbs_g: 70,
      fat_g: 9,
      fiber_g: 10,
      sugars_g: 1,
      sodium_mg: 206,
    });
  });

  it("оставя фибри, захари и натрий null, когато нито един запис няма стойност", () => {
    const totals = totalsFromEntries([
      makeEntry({ fiber_g: null, sugars_g: null, sodium_mg: null }),
    ]);

    expect(totals.fiber_g).toBeNull();
    expect(totals.sugars_g).toBeNull();
    expect(totals.sodium_mg).toBeNull();
  });

  it("връща празни сборове за ден без записи", () => {
    expect(totalsFromEntries([])).toEqual(EMPTY_DAY_TOTALS);
  });
});

describe("седмично обобщение", () => {
  it("маркира дните без записи и сумира само записите за съответния ден", () => {
    const dates = [
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ];
    const days = weeklyTotals(dates, [
      makeEntry({ date: "2026-12-29" }),
      makeEntry({ id: 2, date: "2026-12-29", kcal: 100, protein_g: 5, carbs_g: 10, fat_g: 2 }),
      makeEntry({
        id: 3,
        date: "2027-01-01",
        kcal: 50,
        fiber_g: null,
        sugars_g: null,
        sodium_mg: null,
      }),
    ]);

    expect(days).toHaveLength(7);
    expect(days[0]).toMatchObject({
      date: "2026-12-28",
      hasEntries: false,
      totals: EMPTY_DAY_TOTALS,
    });
    expect(days[1]).toMatchObject({ date: "2026-12-29", hasEntries: true });
    expect(days[1].totals.kcal).toBe(470);
    expect(days[1].totals.protein_g).toBe(18);
    expect(days[4]).toMatchObject({ date: "2027-01-01", hasEntries: true });
    expect(days[4].totals.fiber_g).toBeNull();
    expect(days[6]).toMatchObject({
      date: "2027-01-03",
      hasEntries: false,
      totals: EMPTY_DAY_TOTALS,
    });
  });
});

describe("рецепти и запазени ястия", () => {
  it("изчислява стойности за една порция на рецепта", () => {
    const perServing = recipePerServing(makeRecipe(), [
      makeIngredient(),
      makeIngredient({ id: 2, kcal: 200, protein_g: 10, carbs_g: 20, fat_g: 5, fiber_g: null }),
    ]);

    expect(perServing).toEqual({
      kcal: 150,
      protein_g: 7.5,
      carbs_g: 15,
      fat_g: 3.8,
      fiber_g: 2,
      sugars_g: null,
      sodium_mg: null,
    });
  });

  it("оставя фибрите null, ако нито една съставка няма фибри", () => {
    const perServing = recipePerServing(makeRecipe({ servings_count: 2 }), [
      makeIngredient({ fiber_g: null }),
    ]);

    expect(perServing.fiber_g).toBeNull();
    expect(perServing.kcal).toBe(200);
  });

  it("сумира запазено ястие за една бройка", () => {
    const totals = savedMealTotals([
      makeSavedItem(),
      makeSavedItem({ id: 2, kcal: 100, protein_g: 2, carbs_g: 10, fat_g: 3, fiber_g: null }),
    ]);

    expect(totals).toEqual({
      kcal: 400,
      protein_g: 22,
      carbs_g: 40,
      fat_g: 13,
      fiber_g: 4,
      sugars_g: null,
      sodium_mg: null,
    });
  });

  it("мащабира рецепта според избрания брой порции", () => {
    const recipe = makeRecipe();
    const perServing = recipePerServing(recipe, [makeIngredient()]);
    const entry = buildRecipeEntry({
      date: "2026-12-29",
      mealId: 2,
      recipe,
      perServing,
      servings: 2.5,
    });

    expect(entry).toMatchObject({
      sourceType: "recipe",
      sourceId: 3,
      label: "Супа",
      details: "2,5 порц.",
      servings: 2.5,
      grams: null,
    });
    expect(entry.snapshot).toEqual({
      kcal: 250,
      protein_g: 12.5,
      carbs_g: 25,
      fat_g: 6.3,
      fiber_g: 5,
      sugars_g: null,
      sodium_mg: null,
    });
  });

  it("мащабира запазено ястие според избрания брой ястия", () => {
    const meal = makeSavedMeal();
    const entry = buildSavedMealEntry({
      date: "2026-12-29",
      mealId: 1,
      meal,
      totals: {
        kcal: 400,
        protein_g: 22,
        carbs_g: 40,
        fat_g: 13,
        fiber_g: 4,
        sugars_g: null,
        sodium_mg: null,
      },
      servings: 1.5,
    });

    expect(entry).toMatchObject({
      sourceType: "saved_meal",
      sourceId: 5,
      label: "Комбо",
      details: "1,5 ястия",
      servings: 1.5,
      grams: null,
    });
    expect(entry.snapshot).toEqual({
      kcal: 600,
      protein_g: 33,
      carbs_g: 60,
      fat_g: 19.5,
      fiber_g: 6,
      sugars_g: null,
      sodium_mg: null,
    });
  });
});

describe("snapshot на храна", () => {
  it("изчислява стойностите за грамаж и пази марката и порцията в детайлите", () => {
    const food = makeFood();
    const nutrients = nutrientsForGrams(per100FromFood(food), 250);
    const entry = buildFoodEntry({
      date: "2026-12-29",
      mealId: 2,
      food,
      nutrients,
      servings: 1,
      grams: 250,
      portionLabel: "250 г",
    });

    expect(entry).toMatchObject({
      sourceType: "food",
      sourceId: 7,
      label: "Мляко",
      details: "Тест · 250 г",
      servings: 1,
      grams: 250,
    });
    expect(entry.snapshot).toEqual({
      kcal: 160,
      protein_g: 8,
      carbs_g: 12,
      fat_g: 8.8,
      fiber_g: null,
      sugars_g: 12,
      sodium_mg: 110,
    });
  });

  it("записва 0 за липсващи протеин/въглехидрати/мазнини, но оставя останалите null", () => {
    const food = makeFood({
      brand: null,
      kcal_100g: 200,
      protein_100g: null,
      carbs_100g: null,
      fat_100g: null,
      fiber_100g: null,
      sugars_100g: null,
      sodium_100g: null,
    });
    const nutrients = nutrientsForGrams(per100FromFood(food), 50);
    const entry = buildFoodEntry({
      date: "2026-12-29",
      mealId: 1,
      food,
      nutrients,
      servings: 1,
      grams: 50,
      portionLabel: null,
    });

    expect(entry.details).toBeNull();
    expect(entry.snapshot).toEqual({
      kcal: 100,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
      fiber_g: null,
      sugars_g: null,
      sodium_mg: null,
    });
  });
});

describe("редакция на количество", () => {
  it("мащабира пропорционално snapshot и грамовете при храна в грамове", () => {
    const entry = makeEntry({
      grams: 150,
      servings: 1,
      kcal: 320,
      protein_g: 20,
      carbs_g: 40,
      fat_g: 10,
      fiber_g: 5,
      sugars_g: null,
      sodium_mg: 100,
    });

    const edited = quantityEdit(entry, { mode: "grams", value: 300 });

    expect(edited).toEqual({
      servings: 2,
      grams: 300,
      snapshot: {
        kcal: 640,
        protein_g: 40,
        carbs_g: 80,
        fat_g: 20,
        fiber_g: 10,
        sugars_g: null,
        sodium_mg: 200,
      },
    });
  });

  it("мащабира рецепта според новата бройка порции", () => {
    const entry = makeEntry({
      source_type: "recipe",
      source_id: 3,
      label: "Супа",
      grams: null,
      servings: 2,
      kcal: 300,
      protein_g: 20,
      carbs_g: 30,
      fat_g: 10,
      fiber_g: 3,
      sugars_g: null,
      sodium_mg: null,
    });

    const edited = quantityEdit(entry, { mode: "servings", value: 3 });

    expect(edited).toEqual({
      servings: 3,
      grams: null,
      snapshot: {
        kcal: 450,
        protein_g: 30,
        carbs_g: 45,
        fat_g: 15,
        fiber_g: 4.5,
        sugars_g: null,
        sodium_mg: null,
      },
    });
  });

  it("връща snapshot на записа без промяна при същото количество", () => {
    const entry = makeEntry();
    expect(quantityEdit(entry, { mode: "grams", value: 100 }).snapshot).toEqual(
      entrySnapshot(entry),
    );
  });
});

describe("бързо добавяне и парсване", () => {
  it("пази null за фибри/захари/натрий и записва 0 за липсващи основни макроси", () => {
    expect(
      quickAddSnapshot({
        kcal: 250,
        protein_g: null,
        carbs_g: null,
        fat_g: null,
        fiber_g: null,
        sugars_g: 10,
        sodium_mg: null,
      }),
    ).toEqual({
      kcal: 250,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
      fiber_g: null,
      sugars_g: 10,
      sodium_mg: null,
    });
  });

  it("приема запетая като десетичен разделител и отхвърля отрицателни стойности", () => {
    expect(parseOptionalNonNegative("12,5", "Протеин")).toEqual({ ok: true, value: 12.5 });
    expect(parseOptionalNonNegative("", "Протеин")).toEqual({ ok: true, value: null });
    expect(parseOptionalNonNegative("abc", "Протеин").ok).toBe(false);
    expect(parseOptionalNonNegative("-1", "Протеин").ok).toBe(false);
    expect(parseRequiredNonNegative("0", "Калории")).toEqual({ ok: true, value: 0 });
    const empty = parseRequiredNonNegative("  ", "Калории");
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error).toContain("Калории");
    }
  });

  it("проверява валидността на ISO дата", () => {
    expect(isValidIsoDate("2026-12-29")).toBe(true);
    expect(isValidIsoDate("2026-02-31")).toBe(false);
    expect(isValidIsoDate("29.12.2026")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
  });

  it("показва „—“ за липсваща стойност и форматира числата на български", () => {
    expect(formatAmount(null, 1, "г")).toBe("—");
    expect(formatAmount(12.34, 1, "г")).toBe("12,3 г");
  });

  it("извлича съобщение от грешка с ясен fallback", () => {
    expect(errorMessage(new Error("Няма връзка с базата"))).toBe("Няма връзка с базата");
    expect(errorMessage("нещо", "Резервно съобщение")).toBe("Резервно съобщение");
  });
});
