import { describe, expect, it } from "vitest";
import type {
  FoodRow,
  MealSlotRow,
  RecipeIngredientRow,
  RecipeRow,
  SavedMealItemRow,
} from "../../db/models";
import type { MacroValues } from "../../lib/nutrition";
import {
  buildFoodDiaryInsert,
  buildRecipeDiaryInsert,
  buildSavedMealDiaryInsert,
  convertKjToKcal,
  convertPerServingToPer100gDraft,
  displayNutrientsForGrams,
  emptyOwnFoodDraft,
  emptyRecipeDraft,
  emptySavedMealDraft,
  formatSourceDate,
  hasIncompleteNutrition,
  initialRecipeDraft,
  normalizeBarcode,
  ownFoodMismatchWarningFromDraft,
  parseNumberField,
  pickDefaultMealId,
  previewRecipeIngredient,
  previewSavedMealItem,
  type RecipeLookup,
  recipeIngredientDraftFromRow,
  recipeSummary,
  savedMealTotal,
  validateOwnFoodDraft,
  validateRecipeDraft,
  validateSavedMealDraft,
} from "./foodsLogic";

function makeFood(overrides: Partial<FoodRow> = {}): FoodRow {
  return {
    id: 1,
    source: "usda",
    source_id: "fdc-1",
    barcode: null,
    brand: null,
    name: "Ориз",
    name_original: "Rice",
    aliases: null,
    category: null,
    kcal_100g: 200,
    protein_100g: 10,
    carbs_100g: 20,
    fat_100g: 5,
    fiber_100g: 2,
    sugars_100g: 1,
    sodium_100g: 10,
    salt_100g: null,
    source_license: "CC0",
    source_updated_at: "2026-01-15T10:00:00.000Z",
    is_verified: 1,
    created_at: "2026-01-15T10:00:00.000Z",
    updated_at: "2026-01-15T10:00:00.000Z",
    ...overrides,
  };
}

function makeRecipe(overrides: Partial<RecipeRow> = {}): RecipeRow {
  return {
    id: 3,
    name: "Ориз с масло",
    description: null,
    servings_count: 2,
    created_at: "2026-01-15T10:00:00.000Z",
    updated_at: "2026-01-15T10:00:00.000Z",
    ...overrides,
  };
}

function makeIngredientRow(overrides: Partial<RecipeIngredientRow> = {}): RecipeIngredientRow {
  return {
    id: 1,
    recipe_id: 3,
    food_id: 7,
    label: "Ориз",
    grams: 200,
    kcal: 400,
    protein_g: 20,
    carbs_g: 40,
    fat_g: 10,
    fiber_g: 4,
    sort_order: 0,
    created_at: "2026-01-15T10:00:00.000Z",
    updated_at: "2026-01-15T10:00:00.000Z",
    ...overrides,
  };
}

function makeSavedMealItem(overrides: Partial<SavedMealItemRow> = {}): SavedMealItemRow {
  return {
    id: 1,
    saved_meal_id: 4,
    item_type: "food",
    food_id: 1,
    recipe_id: null,
    label: "Ориз",
    servings: 1.5,
    grams: 150,
    kcal: 300,
    protein_g: 15,
    carbs_g: 30,
    fat_g: 7.5,
    fiber_g: 3,
    sort_order: 0,
    created_at: "2026-01-15T10:00:00.000Z",
    updated_at: "2026-01-15T10:00:00.000Z",
    ...overrides,
  };
}

const recipeLookup: RecipeLookup = new Map([
  [
    5,
    {
      name: "Ориз с масло",
      perServing: {
        kcal: 250,
        protein_g: 12,
        carbs_g: 30,
        fat_g: 9,
        fiber_g: 3,
        sugars_g: null,
        sodium_mg: null,
      },
    },
  ],
]);

describe("formatSourceDate", () => {
  it("форматира дата и дата-час като ДД.ММ.ГГГГ", () => {
    expect(formatSourceDate("2026-01-15T10:00:00.000Z")).toBe("15.01.2026");
    expect(formatSourceDate("2026-01-15")).toBe("15.01.2026");
  });

  it("връща тире при липсваща или невалидна дата", () => {
    expect(formatSourceDate(null)).toBe("—");
    expect(formatSourceDate("")).toBe("—");
    expect(formatSourceDate("не е дата")).toBe("—");
  });
});

describe("нормализация и непълни записи", () => {
  it("маха интервалите от баркода", () => {
    expect(normalizeBarcode("  123 456  ")).toBe("123456");
  });

  it("отбелязва запис като непълен при липсваща стойност", () => {
    expect(hasIncompleteNutrition(makeFood())).toBe(false);
    expect(hasIncompleteNutrition(makeFood({ sugars_100g: null }))).toBe(true);
    expect(hasIncompleteNutrition(makeFood({ fiber_100g: null }))).toBe(true);
  });

  it("не превръща липсващите стойности в 0 при показване за количество", () => {
    const view = displayNutrientsForGrams(
      makeFood({ protein_100g: null, carbs_100g: null, fiber_100g: null }),
      50,
    );
    expect(view.kcal).toBe(100);
    expect(view.protein_g).toBeNull();
    expect(view.carbs_g).toBeNull();
    expect(view.fiber_g).toBeNull();
    expect(view.fat_g).toBe(2.5);
    expect(view.sugars_g).toBe(0.5);
    expect(view.sodium_mg).toBe(5);
  });
});

describe("parseNumberField", () => {
  it("приема десетична запетая и точка", () => {
    expect(parseNumberField("1,5")).toEqual({ state: "value", value: 1.5 });
    expect(parseNumberField(" 0.25 ")).toEqual({ state: "value", value: 0.25 });
    expect(parseNumberField("-2")).toEqual({ state: "value", value: -2 });
  });

  it("различава празно поле от невалидно число", () => {
    expect(parseNumberField("")).toEqual({ state: "empty" });
    expect(parseNumberField("много")).toEqual({ state: "invalid" });
    expect(parseNumberField("1,2,3")).toEqual({ state: "invalid" });
  });
});

describe("validateOwnFoodDraft", () => {
  it("изисква име и калории, а празните макроси оставя null", () => {
    const draft = emptyOwnFoodDraft();
    const empty = validateOwnFoodDraft(draft);
    expect(empty.values).toBeNull();
    expect(empty.errors.name).toBe("Въведи име на храната.");
    expect(empty.errors.kcal).toBe("Въведи калориите за 100 г.");

    const result = validateOwnFoodDraft({
      ...draft,
      name: "  Домашно сирене ",
      kcal: "250,5",
    });
    expect(result.errors).toEqual({});
    expect(result.values).not.toBeNull();
    expect(result.values?.name).toBe("Домашно сирене");
    expect(result.values?.kcal_100g).toBe(250.5);
    expect(result.values?.protein_100g).toBeNull();
    expect(result.values?.carbs_100g).toBeNull();
    expect(result.values?.fat_100g).toBeNull();
    expect(result.values?.fiber_100g).toBeNull();
    expect(result.values?.sugars_100g).toBeNull();
    expect(result.values?.sodium_100g).toBeNull();
    expect(result.values?.salt_100g).toBeNull();
    expect(result.values?.barcode).toBeNull();
    expect(result.values?.aliases).toBeNull();
    expect(result.values?.servings).toEqual([]);
  });

  it("нормализира баркод, алтернативни имена и порции", () => {
    const draft = {
      ...emptyOwnFoodDraft(),
      name: "Хляб",
      kcal: "260",
      protein: "8",
      barcode: " 123 456 ",
      aliases: "хляб,  филия , ",
      servings: [
        { key: "s1", label: "филия", grams: "30", isDefault: true },
        { key: "s2", label: "", grams: "", isDefault: false },
      ],
    };
    const result = validateOwnFoodDraft(draft);
    expect(result.values?.barcode).toBe("123456");
    expect(result.values?.aliases).toBe("хляб, филия");
    expect(result.values?.protein_100g).toBe(8);
    expect(result.values?.servings).toEqual([{ label: "филия", grams: 30, isDefault: true }]);
  });

  it("връща български грешки за отрицателни, невалидни и празни порции", () => {
    const result = validateOwnFoodDraft({
      ...emptyOwnFoodDraft(),
      name: "Хляб",
      kcal: "260",
      protein: "-1",
      carbs: "много",
      fat: "3",
      servings: [{ key: "s1", label: "филия", grams: "0", isDefault: true }],
    });
    expect(result.values).toBeNull();
    expect(result.errors.protein).toContain("отрицателен");
    expect(result.errors.carbs).toContain("число");
    expect(result.errors.fat).toBeUndefined();
    expect(result.errors.servings).toContain("по-голямо от 0");

    const missingLabel = validateOwnFoodDraft({
      ...emptyOwnFoodDraft(),
      name: "Хляб",
      kcal: "260",
      servings: [{ key: "s1", label: "", grams: "30", isDefault: false }],
    });
    expect(missingLabel.errors.servings).toBe("Всяка порция трябва да има име.");
  });
});

describe("помощни изчисления за собствени храни", () => {
  it("преобразува kJ в kcal чрез делене на 4,184", () => {
    expect(convertKjToKcal("418,4")).toEqual({ kcal: 100, error: null });
    expect(convertKjToKcal("1000").kcal).toBe(239);
    expect(convertKjToKcal("").error).toBe("Въведи енергия в kJ.");
    expect(convertKjToKcal("abc").error).toBe("Енергията в kJ трябва да е число.");
    expect(convertKjToKcal("-5").error).toBe("Енергията не може да е отрицателна.");
  });

  it("преобразува стойности за порция в стойности за 100 г", () => {
    const result = convertPerServingToPer100gDraft({
      kcal: "250",
      protein: "20",
      carbs: "25",
      fat: "10",
      fiber: "3",
      servingGrams: "50",
    });
    expect(result.errors).toEqual({});
    expect(result.values).toEqual({
      kcal_100g: 500,
      protein_100g: 40,
      carbs_100g: 50,
      fat_100g: 20,
      fiber_100g: 6,
    });
  });

  it("не превръща празен макрос в 0 при преобразуването за 100 г", () => {
    const result = convertPerServingToPer100gDraft({
      kcal: "100",
      protein: "",
      carbs: "",
      fat: "",
      fiber: "",
      servingGrams: "40",
    });
    expect(result.values).toEqual({
      kcal_100g: 250,
      protein_100g: null,
      carbs_100g: null,
      fat_100g: null,
      fiber_100g: null,
    });
  });

  it("изисква положителен грамаж на порцията и калории за порция", () => {
    const result = convertPerServingToPer100gDraft({
      kcal: "",
      protein: "",
      carbs: "",
      fat: "",
      fiber: "",
      servingGrams: "0",
    });
    expect(result.values).toBeNull();
    expect(result.errors.kcal).toBe("Въведи калориите за една порция.");
    expect(result.errors.servingGrams).toBe(
      "Грамажът на порцията трябва да е число по-голямо от 0.",
    );
  });

  it("предупреждава при очевидно несъответствие между калории и макроси без корекция", () => {
    const warning = ownFoodMismatchWarningFromDraft({
      ...emptyOwnFoodDraft(),
      kcal: "500",
      protein: "5",
      carbs: "0",
      fat: "0",
    });
    expect(warning).toContain("не съответстват на макросите");
    expect(
      ownFoodMismatchWarningFromDraft({
        ...emptyOwnFoodDraft(),
        kcal: "200",
        protein: "20",
        carbs: "30",
        fat: "5",
      }),
    ).toBeNull();
    expect(ownFoodMismatchWarningFromDraft({ ...emptyOwnFoodDraft(), kcal: "200" })).toBeNull();
  });
});

describe("рецепти", () => {
  it("изчислява стойности за реда от храна за 100 г и грамове", () => {
    const preview = previewRecipeIngredient({
      ...emptyRecipeDraft().ingredients[0],
      foodId: 1,
      food: makeFood(),
      grams: "150",
    });
    expect(preview.error).toBeNull();
    expect(preview.label).toBe("Ориз");
    expect(preview.grams).toBe(150);
    expect(preview.nutrients?.kcal).toBe(300);
    expect(preview.nutrients?.protein_g).toBe(15);
    expect(preview.nutrients?.carbs_g).toBe(30);
    expect(preview.nutrients?.fat_g).toBe(7.5);
    expect(preview.nutrients?.fiber_g).toBe(3);
  });

  it("изисква избрана храна, име и калории при ръчна съставка", () => {
    const base = emptyRecipeDraft().ingredients[0];
    const noFood = previewRecipeIngredient({ ...base, grams: "100" });
    expect(noFood.error).toContain("Избери храна");

    const manualNoName = previewRecipeIngredient({
      ...base,
      mode: "manual",
      grams: "100",
      kcal100: "100",
    });
    expect(manualNoName.error).toBe("Въведи име на съставката.");

    const manualNoKcal = previewRecipeIngredient({
      ...base,
      mode: "manual",
      label: "Масло",
      grams: "100",
    });
    expect(manualNoKcal.error).toContain("калории за 100 г");

    const badGrams = previewRecipeIngredient({ ...base, food: makeFood(), grams: "0" });
    expect(badGrams.error).toBe("Грамовете трябва да са число по-голямо от 0.");
  });

  it("валидира и изчислява рецепта с каталожна и ръчна съставка", () => {
    const draft = {
      name: "Ориз с масло",
      description: "  Обикновена рецепта  ",
      servingsCount: "2",
      ingredients: [
        {
          ...emptyRecipeDraft().ingredients[0],
          key: "a",
          foodId: 7,
          food: makeFood({ id: 7 }),
          grams: "200",
        },
        {
          ...emptyRecipeDraft().ingredients[0],
          key: "b",
          mode: "manual" as const,
          label: "Масло",
          grams: "50",
          kcal100: "700",
          protein100: "",
          carbs100: "0",
          fat100: "80",
          fiber100: "",
        },
      ],
    };

    const result = validateRecipeDraft(draft);
    expect(result.errors).toEqual({ rows: {} });
    expect(result.values).not.toBeNull();
    expect(result.values?.name).toBe("Ориз с масло");
    expect(result.values?.description).toBe("Обикновена рецепта");
    expect(result.values?.servingsCount).toBe(2);
    expect(result.values?.ingredients).toHaveLength(2);
    expect(result.values?.ingredients[0]).toMatchObject({
      foodId: 7,
      label: "Ориз",
      grams: 200,
      kcal: 400,
      protein_g: 20,
      carbs_g: 40,
      fat_g: 10,
      fiber_g: 4,
    });
    expect(result.values?.ingredients[1]).toMatchObject({
      foodId: null,
      label: "Масло",
      grams: 50,
      kcal: 350,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 40,
      fiber_g: null,
    });
    expect(result.values?.total.kcal).toBe(750);
    expect(result.values?.total.protein_g).toBe(20);
    expect(result.values?.total.carbs_g).toBe(40);
    expect(result.values?.total.fat_g).toBe(50);
    expect(result.values?.total.fiber_g).toBe(4);
    expect(result.values?.perServing).toEqual({
      kcal: 375,
      protein_g: 10,
      carbs_g: 20,
      fat_g: 25,
      fiber_g: 2,
      sugars_g: null,
      sodium_mg: null,
    });
  });

  it("връща грешки за име, порции, липсващи съставки и невалидни редове", () => {
    const empty = validateRecipeDraft({
      name: " ",
      description: "",
      servingsCount: "0",
      ingredients: [],
    });
    expect(empty.values).toBeNull();
    expect(empty.errors.name).toBe("Въведи име на рецептата.");
    expect(empty.errors.servingsCount).toContain("по-голямо от 0");
    expect(empty.errors.ingredients).toBe("Добави поне една съставка.");

    const badRow = validateRecipeDraft({
      ...emptyRecipeDraft(),
      name: "Тест",
      servingsCount: "1",
      ingredients: [
        {
          ...emptyRecipeDraft().ingredients[0],
          key: "row-1",
          mode: "manual",
          label: "Без калории",
          grams: "100",
        },
      ],
    });
    expect(badRow.values).toBeNull();
    expect(badRow.errors.rows["row-1"]).toContain("калории за 100 г");
  });

  it("възстановява ръчен ред от записани стойности, когато храната липсва", () => {
    const row = makeIngredientRow({ food_id: null, label: "Изчезнала храна" });
    const draft = recipeIngredientDraftFromRow(row, null);
    expect(draft.mode).toBe("manual");
    expect(draft.label).toBe("Изчезнала храна");
    expect(draft.grams).toBe("200");
    expect(draft.kcal100).toBe("200");
    expect(draft.protein100).toBe("10");
    expect(draft.carbs100).toBe("20");
    expect(draft.fat100).toBe("5");
    expect(draft.fiber100).toBe("2");

    const withFood = recipeIngredientDraftFromRow(
      makeIngredientRow(),
      makeFood({ id: 7, name: "Ориз", brand: "Марка" }),
    );
    expect(withFood.mode).toBe("catalog");
    expect(withFood.foodId).toBe(7);
    expect(withFood.label).toBe("Ориз (Марка)");

    const initial = initialRecipeDraft(makeRecipe(), [row], new Map());
    expect(initial.ingredients[0]?.mode).toBe("manual");
    expect(initial.servingsCount).toBe("2");
  });

  it("обобщава общо и за порция от записаните съставки", () => {
    const recipe = makeRecipe({ servings_count: 4 });
    const rows = [
      makeIngredientRow({ kcal: 400, protein_g: 20, carbs_g: 40, fat_g: 10, fiber_g: 4 }),
      makeIngredientRow({
        id: 2,
        kcal: 320,
        protein_g: 12,
        carbs_g: 28,
        fat_g: 12,
        fiber_g: null,
      }),
    ];
    const summary = recipeSummary(recipe, rows);
    expect(summary.total.kcal).toBe(720);
    expect(summary.perServing).toEqual({
      kcal: 180,
      protein_g: 8,
      carbs_g: 17,
      fat_g: 5.5,
      fiber_g: 1,
      sugars_g: null,
      sodium_mg: null,
    });
  });
});

describe("ястия", () => {
  it("изчислява храна в грамове и рецепта в порции", () => {
    const foodItem = {
      ...emptySavedMealDraft().items[0],
      foodId: 1,
      food: makeFood(),
      quantity: "150",
    };
    const foodPreview = previewSavedMealItem(foodItem, recipeLookup);
    expect(foodPreview).toMatchObject({
      label: "Ориз",
      grams: 150,
      servings: 1.5,
      error: null,
    });
    expect(foodPreview.nutrients?.kcal).toBe(300);
    expect(foodPreview.nutrients?.protein_g).toBe(15);
    expect(foodPreview.nutrients?.fiber_g).toBe(3);

    const recipeItem = {
      ...emptySavedMealDraft().items[0],
      mode: "recipe" as const,
      recipeId: 5,
      quantity: "2",
    };
    const recipePreview = previewSavedMealItem(recipeItem, recipeLookup);
    expect(recipePreview).toMatchObject({
      label: "Ориз с масло",
      servings: 2,
      grams: null,
      error: null,
    });
    expect(recipePreview.nutrients?.kcal).toBe(500);
    expect(recipePreview.nutrients?.protein_g).toBe(24);
    expect(recipePreview.nutrients?.carbs_g).toBe(60);
    expect(recipePreview.nutrients?.fat_g).toBe(18);
    expect(recipePreview.nutrients?.fiber_g).toBe(6);
  });

  it("връща грешки при липсващ избор или невалидно количество", () => {
    const base = emptySavedMealDraft().items[0];
    expect(previewSavedMealItem({ ...base, quantity: "100" }, recipeLookup).error).toBe(
      "Избери храна от каталога.",
    );
    expect(
      previewSavedMealItem({ ...base, food: makeFood(), quantity: "0" }, recipeLookup).error,
    ).toBe("Количеството трябва да е число по-голямо от 0.");
    expect(
      previewSavedMealItem({ ...base, mode: "recipe", recipeId: 5, quantity: "0" }, recipeLookup)
        .error,
    ).toBe("Броят порции трябва да е число по-голямо от 0.");
    expect(
      previewSavedMealItem({ ...base, mode: "recipe", recipeId: 99, quantity: "1" }, recipeLookup)
        .error,
    ).toBe("Рецептата не е намерена. Избери друга.");
  });

  it("валидира ястие и сумира елементите", () => {
    const draft = {
      name: "  Обед ",
      items: [
        {
          ...emptySavedMealDraft().items[0],
          key: "food",
          foodId: 1,
          food: makeFood(),
          quantity: "150",
        },
        {
          ...emptySavedMealDraft().items[0],
          key: "recipe",
          mode: "recipe" as const,
          recipeId: 5,
          quantity: "2",
        },
      ],
    };
    const result = validateSavedMealDraft(draft, recipeLookup);
    expect(result.errors).toEqual({ rows: {} });
    expect(result.values?.name).toBe("Обед");
    expect(result.values?.items).toHaveLength(2);
    expect(result.values?.items[0]).toMatchObject({
      itemType: "food",
      foodId: 1,
      recipeId: null,
      label: "Ориз",
      servings: 1.5,
      grams: 150,
      kcal: 300,
      protein_g: 15,
      carbs_g: 30,
      fat_g: 7.5,
      fiber_g: 3,
    });
    expect(result.values?.items[1]).toMatchObject({
      itemType: "recipe",
      foodId: null,
      recipeId: 5,
      label: "Ориз с масло",
      servings: 2,
      grams: null,
      kcal: 500,
      fiber_g: 6,
    });
    expect(result.values?.total).toEqual({
      kcal: 800,
      protein_g: 39,
      carbs_g: 90,
      fat_g: 25.5,
      fiber_g: 9,
      sugars_g: null,
      sodium_mg: null,
    });
  });

  it("пази snapshot елемент, чиято храна или рецепта вече липсва", () => {
    const snapshotItem = {
      ...emptySavedMealDraft().items[0],
      key: "snap",
      mode: "snapshot" as const,
      snapshot: {
        itemType: "food" as const,
        foodId: null,
        recipeId: null,
        label: "Изчезнала храна",
        servings: 1,
        grams: 80,
        nutrition: {
          kcal: 160,
          protein_g: 8,
          carbs_g: 20,
          fat_g: 6,
          fiber_g: null,
          sugars_g: null,
          sodium_mg: null,
        },
      },
    };
    const preview = previewSavedMealItem(snapshotItem, recipeLookup);
    expect(preview.error).toBeNull();
    expect(preview.label).toBe("Изчезнала храна");
    expect(preview.nutrients?.kcal).toBe(160);

    const result = validateSavedMealDraft(
      { name: "Старо ястие", items: [snapshotItem] },
      recipeLookup,
    );
    expect(result.values?.items[0]).toEqual({
      itemType: "food",
      foodId: null,
      recipeId: null,
      label: "Изчезнала храна",
      servings: 1,
      grams: 80,
      kcal: 160,
      protein_g: 8,
      carbs_g: 20,
      fat_g: 6,
      fiber_g: null,
    });
  });

  it("изисква име и поне един елемент", () => {
    const result = validateSavedMealDraft({ name: "", items: [] }, recipeLookup);
    expect(result.values).toBeNull();
    expect(result.errors.name).toBe("Въведи име на ястието.");
    expect(result.errors.items).toBe("Добави поне един елемент.");
  });
});

describe("записи в дневника", () => {
  it("създава snapshot за храна с грамове и сурови стойности", () => {
    const food = makeFood({ carbs_100g: null, fiber_100g: null, brand: "Марка" });
    const entry = buildFoodDiaryInsert({
      food,
      date: "2026-01-20",
      mealId: 2,
      servings: 1.5,
      grams: 150,
    });
    expect(entry).toEqual({
      date: "2026-01-20",
      mealId: 2,
      sourceType: "food",
      sourceId: 1,
      label: "Ориз",
      details: "150 г · Марка",
      servings: 1.5,
      grams: 150,
      kcal: 300,
      protein_g: 15,
      carbs_g: 0,
      fat_g: 7.5,
      fiber_g: null,
      sugars_g: 1.5,
      sodium_mg: 15,
    });
  });

  it("създава snapshot за рецепта за избран брой порции", () => {
    const perServing: MacroValues = {
      kcal: 250,
      protein_g: 12,
      carbs_g: 30,
      fat_g: 9,
      fiber_g: 3,
      sugars_g: null,
      sodium_mg: null,
    };
    const entry = buildRecipeDiaryInsert({
      recipe: { id: 3, name: "Ориз с масло" },
      perServing,
      date: "2026-01-20",
      mealId: 2,
      servings: 2,
    });
    expect(entry).toMatchObject({
      sourceType: "recipe",
      sourceId: 3,
      label: "Ориз с масло",
      servings: 2,
      grams: null,
      kcal: 500,
      protein_g: 24,
      carbs_g: 60,
      fat_g: 18,
      fiber_g: 6,
      sugars_g: null,
      sodium_mg: null,
    });
    expect(entry.details).toContain("2");
  });

  it("създава snapshot за запазено ястие, умножен по брой ястия", () => {
    const total: MacroValues = {
      kcal: 800,
      protein_g: 39,
      carbs_g: 90,
      fat_g: 25.5,
      fiber_g: 9,
      sugars_g: null,
      sodium_mg: null,
    };
    const entry = buildSavedMealDiaryInsert({
      savedMeal: { id: 4, name: "Обед" },
      total,
      date: "2026-01-20",
      mealId: 2,
      count: 2,
    });
    expect(entry).toMatchObject({
      sourceType: "saved_meal",
      sourceId: 4,
      label: "Обед",
      servings: 2,
      grams: null,
      kcal: 1600,
      protein_g: 78,
      carbs_g: 180,
      fat_g: 51,
      fiber_g: 18,
    });
  });
});

describe("избор на хранене по подразбиране", () => {
  const slots: Array<Pick<MealSlotRow, "id" | "key">> = [
    { id: 1, key: "breakfast" },
    { id: 2, key: "lunch" },
    { id: 3, key: "dinner" },
  ];

  it("предпочита обяда, после първото хранене, а при празен списък връща null", () => {
    expect(pickDefaultMealId(slots)).toBe(2);
    expect(pickDefaultMealId([slots[0], slots[2]])).toBe(1);
    expect(pickDefaultMealId([])).toBeNull();
  });
});

describe("порции по подразбиране", () => {
  it("оставя само една порция по подразбиране", () => {
    const result = validateOwnFoodDraft({
      ...emptyOwnFoodDraft(),
      name: "Сирене",
      kcal: "250",
      servings: [
        { key: "s1", label: "порция", grams: "50", isDefault: true },
        { key: "s2", label: "филия", grams: "30", isDefault: true },
      ],
    });
    expect(result.values?.servings).toEqual([
      { label: "порция", grams: 50, isDefault: true },
      { label: "филия", grams: 30, isDefault: false },
    ]);
  });
});

describe("savedMealTotal", () => {
  it("сумира snapshot стойностите на елементите", () => {
    const total = savedMealTotal([
      makeSavedMealItem(),
      makeSavedMealItem({
        id: 2,
        kcal: 200,
        protein_g: 10,
        carbs_g: 20,
        fat_g: 5,
        fiber_g: null,
      }),
    ]);
    expect(total).toEqual({
      kcal: 500,
      protein_g: 25,
      carbs_g: 50,
      fat_g: 12.5,
      fiber_g: 3,
      sugars_g: null,
      sodium_mg: null,
    });
  });
});
