import { describe, expect, it } from "vitest";
import type { GoalsRow, MealPlanItemRow, MealSlotRow } from "../../db/models";
import {
  activeGoalForDate,
  aggregateGroceryItems,
  averageNutrition,
  buildPlannerWeekView,
  buildRecipeNutritionMap,
  buildSavedMealNutritionMap,
  formatGroceryListText,
  formatGroceryQuantity,
  groceryKey,
  groupGroceryRowsByUnit,
  isValidIsoDate,
  manualGrocerySettingKey,
  parseManualGroceryKeys,
  planGrocerySync,
  planItemNutrition,
  recipePerServing,
  serializeManualGroceryKeys,
  ZERO_NUTRITION,
} from "./calculations";

describe("recipePerServing", () => {
  it("сумира съставките и разделя на броя порции", () => {
    const perServing = recipePerServing(
      [
        { kcal: 400, protein_g: 20, carbs_g: 50, fat_g: 10, fiber_g: 5 },
        { kcal: 200, protein_g: 30, carbs_g: 10, fat_g: 5, fiber_g: null },
      ],
      4,
    );

    expect(perServing).toEqual({
      kcal: 150,
      protein_g: 12.5,
      carbs_g: 15,
      fat_g: 3.8,
      fiber_g: 1.3,
    });
  });

  it("връща нули при невалиден брой порции или празни съставки", () => {
    expect(
      recipePerServing([{ kcal: 100, protein_g: 10, carbs_g: 10, fat_g: 5, fiber_g: 2 }], 0),
    ).toEqual(ZERO_NUTRITION);
    expect(recipePerServing([], 4)).toEqual(ZERO_NUTRITION);
  });
});

describe("buildRecipeNutritionMap / buildSavedMealNutritionMap", () => {
  it("групира съставките по рецепта и пази стойностите за една порция", () => {
    const map = buildRecipeNutritionMap(
      [
        { id: 1, servings_count: 2 },
        { id: 2, servings_count: 4 },
      ],
      [
        { recipe_id: 1, kcal: 200, protein_g: 10, carbs_g: 20, fat_g: 5, fiber_g: null },
        { recipe_id: 1, kcal: 100, protein_g: 5, carbs_g: 10, fat_g: 2, fiber_g: 4 },
        { recipe_id: 2, kcal: 400, protein_g: 20, carbs_g: 40, fat_g: 10, fiber_g: 2 },
      ],
    );

    expect(map.get(1)).toEqual({
      kcal: 150,
      protein_g: 7.5,
      carbs_g: 15,
      fat_g: 3.5,
      fiber_g: 2,
    });
    expect(map.get(2)).toEqual({
      kcal: 100,
      protein_g: 5,
      carbs_g: 10,
      fat_g: 2.5,
      fiber_g: 0.5,
    });
  });

  it("сумира запазените ястия от техните items", () => {
    const map = buildSavedMealNutritionMap(
      [{ id: 1 }, { id: 2 }],
      [
        { saved_meal_id: 1, kcal: 300, protein_g: 20, carbs_g: 30, fat_g: 10, fiber_g: 5 },
        { saved_meal_id: 1, kcal: 150, protein_g: 10, carbs_g: 20, fat_g: 5, fiber_g: null },
      ],
    );

    expect(map.get(1)).toEqual({
      kcal: 450,
      protein_g: 30,
      carbs_g: 50,
      fat_g: 15,
      fiber_g: 5,
    });
    expect(map.get(2)).toEqual(ZERO_NUTRITION);
  });
});

describe("planItemNutrition", () => {
  const recipeNutrition = new Map([
    [1, { kcal: 150, protein_g: 10, carbs_g: 15, fat_g: 5, fiber_g: 2 }],
  ]);
  const savedNutrition = new Map([
    [5, { kcal: 400, protein_g: 30, carbs_g: 40, fat_g: 12, fiber_g: 6 }],
  ]);

  it("умножава рецептата по броя порции на елемента", () => {
    expect(
      planItemNutrition(
        { recipe_id: 1, saved_meal_id: null, servings: 2 },
        recipeNutrition,
        savedNutrition,
      ),
    ).toEqual({
      kind: "recipe",
      hasNutrition: true,
      nutrients: { kcal: 300, protein_g: 20, carbs_g: 30, fat_g: 10, fiber_g: 4 },
    });
  });

  it("умножава запазеното ястие по броя порции на елемента", () => {
    expect(
      planItemNutrition(
        { recipe_id: null, saved_meal_id: 5, servings: 1.5 },
        recipeNutrition,
        savedNutrition,
      ),
    ).toEqual({
      kind: "saved_meal",
      hasNutrition: true,
      nutrients: { kcal: 600, protein_g: 45, carbs_g: 60, fat_g: 18, fiber_g: 9 },
    });
  });

  it("ръчният запис е без хранителни стойности", () => {
    expect(
      planItemNutrition(
        { recipe_id: null, saved_meal_id: null, servings: 2 },
        recipeNutrition,
        savedNutrition,
      ),
    ).toEqual({
      kind: "manual",
      hasNutrition: false,
      nutrients: ZERO_NUTRITION,
    });
  });

  it("липсваща (изтрита) рецепта не дава хранителни стойности", () => {
    expect(
      planItemNutrition(
        { recipe_id: 99, saved_meal_id: null, servings: 2 },
        recipeNutrition,
        savedNutrition,
      ),
    ).toEqual({
      kind: "recipe",
      hasNutrition: false,
      nutrients: ZERO_NUTRITION,
    });
    expect(
      planItemNutrition(
        { recipe_id: null, saved_meal_id: 99, servings: 1 },
        recipeNutrition,
        savedNutrition,
      ),
    ).toEqual({
      kind: "saved_meal",
      hasNutrition: false,
      nutrients: ZERO_NUTRITION,
    });
  });
});

describe("activeGoalForDate", () => {
  const goals: GoalsRow[] = [
    {
      id: 2,
      effective_from: "2027-01-05",
      calories: 1800,
      protein_g: 130,
      carbs_g: 180,
      fat_g: 60,
      created_at: "",
    },
    {
      id: 1,
      effective_from: "2027-01-01",
      calories: 2000,
      protein_g: 120,
      carbs_g: 200,
      fat_g: 70,
      created_at: "",
    },
  ];

  it("избира последната цел с effective_from <= деня", () => {
    expect(activeGoalForDate(goals, "2026-12-31")).toBeNull();
    expect(activeGoalForDate(goals, "2027-01-04")?.calories).toBe(2000);
    expect(activeGoalForDate(goals, "2027-01-05")?.calories).toBe(1800);
    expect(activeGoalForDate(goals, "2027-02-01")?.calories).toBe(1800);
  });
});

describe("aggregateGroceryItems", () => {
  const recipes = [
    {
      id: 1,
      servings_count: 4,
      ingredients: [
        { name: "Домат", grams: 400 },
        { name: "Сол", grams: 10 },
      ],
    },
    {
      id: 2,
      servings_count: 2,
      ingredients: [
        { name: " домат ", grams: 300 },
        { name: "Зехтин", grams: 50, unit: "мл" },
      ],
    },
    {
      id: 3,
      servings_count: 2,
      ingredients: [{ name: "Домат", grams: 100, unit: "мл" }],
    },
  ];

  it("агрегира по нормализирано име и мярка, съобразно порциите", () => {
    const result = aggregateGroceryItems(
      [
        { recipe_id: 1, servings: 2 }, // × 2/4 → домат 200 г, сол 5 г
        { recipe_id: 2, servings: 4 }, // × 4/2 → домат 600 г, зехтин 100 мл
        { recipe_id: 3, servings: 2 }, // × 2/2 → домат 100 мл
        { recipe_id: null, servings: 1 },
        { recipe_id: 999, servings: 1 },
      ],
      recipes,
    );

    expect(
      result.map(({ name, unit, quantity }) => ({
        name,
        unit,
        quantity,
      })),
    ).toEqual([
      { name: "домат", unit: "г", quantity: 800 },
      { name: "домат", unit: "мл", quantity: 100 },
      { name: "зехтин", unit: "мл", quantity: 100 },
      { name: "сол", unit: "г", quantity: 5 },
    ]);
    expect(result[0]?.key).toBe(groceryKey("Домат", "г"));
  });

  it("не преобразува различни мерки и пропуска невалидни/изтрити рецепти", () => {
    const result = aggregateGroceryItems(
      [
        { recipe_id: 1, servings: 4 },
        { recipe_id: 2, servings: 2 },
        { recipe_id: 3, servings: 2 },
      ],
      [
        {
          id: 1,
          servings_count: 4,
          ingredients: [{ name: "Мляко", grams: 250, unit: "мл" }],
        },
        {
          id: 2,
          servings_count: 2,
          ingredients: [{ name: "Мляко", grams: 500, unit: "г" }],
        },
        {
          id: 3,
          servings_count: 0,
          ingredients: [{ name: "Захар", grams: 100 }],
        },
      ],
    );

    expect(result.map(({ name, unit, quantity }) => ({ name, unit, quantity }))).toEqual([
      { name: "мляко", unit: "г", quantity: 500 },
      { name: "мляко", unit: "мл", quantity: 250 },
    ]);
  });

  it("връща празен списък без планирани рецепти", () => {
    expect(aggregateGroceryItems([{ recipe_id: null, servings: 1 }], recipes)).toEqual([]);
    expect(aggregateGroceryItems([], recipes)).toEqual([]);
  });
});

describe("planGrocerySync", () => {
  const tomatoKey = groceryKey("домат", "г");
  const chickenKey = groceryKey("пиле", "г");
  const breadKey = groceryKey("Хляб", "бр.");
  const aggregated = [
    { key: tomatoKey, name: "домат", quantity: 800, unit: "г" },
    { key: chickenKey, name: "пиле", quantity: 500, unit: "г" },
  ];
  const existing = [
    { id: 1, name: "Домат", quantity: 400, unit: "г", checked: 1 },
    { id: 2, name: "Остарял", quantity: 100, unit: "г", checked: 0 },
    { id: 3, name: "Хляб", quantity: 2, unit: "бр.", checked: 1 },
  ];

  it("пази отметките, обновява количествата, добавя нови и премахва остарели", () => {
    const actions = planGrocerySync(aggregated, existing, [breadKey]);

    expect(actions).toContainEqual({
      type: "update",
      id: 1,
      name: "домат",
      quantity: 800,
      unit: "г",
      checked: 1,
    });
    expect(actions).toContainEqual({
      type: "insert",
      name: "пиле",
      quantity: 500,
      unit: "г",
    });
    expect(actions).toContainEqual({ type: "delete", id: 2 });
    expect(actions.some((action) => action.type === "delete" && action.id === 3)).toBe(false);
    expect(actions).toHaveLength(3);
  });

  it("не пипа ръчно добавените артикули и не прави излишни обновявания", () => {
    const actions = planGrocerySync(
      aggregated,
      [
        { id: 10, name: "домат", quantity: 800, unit: "г", checked: 1 },
        { id: 11, name: "Пиле", quantity: 500, unit: "г", checked: 0 },
        { id: 12, name: "Хляб", quantity: 2, unit: "бр.", checked: 1 },
      ],
      [breadKey],
    );

    expect(actions).toEqual([]);
  });

  it("при съвпадение с ръчен артикул пази по-голямото количество", () => {
    expect(
      planGrocerySync(
        [{ key: chickenKey, name: "пиле", quantity: 500, unit: "г" }],
        [{ id: 20, name: "Пиле", quantity: 800, unit: "г", checked: 0 }],
        [chickenKey],
      ),
    ).toEqual([]);
  });

  it("премахва дубликати и пази отметката върху оставащия ред", () => {
    const actions = planGrocerySync(
      [{ key: chickenKey, name: "пиле", quantity: 500, unit: "г" }],
      [
        { id: 30, name: "Пиле", quantity: 500, unit: "г", checked: 0 },
        { id: 31, name: "пиле", quantity: 200, unit: "г", checked: 1 },
      ],
      [],
    );

    expect(actions).toContainEqual({
      type: "update",
      id: 31,
      name: "пиле",
      quantity: 500,
      unit: "г",
      checked: 1,
    });
    expect(actions).toContainEqual({ type: "delete", id: 30 });
  });
});

describe("formatGroceryListText / formatGroceryQuantity", () => {
  it("оформя текст за клипборда с отметки и количества", () => {
    const title = "Списък за пазаруване — 04.01.2027 – 10.01.2027";
    const text = formatGroceryListText(title, [
      { name: "домат", quantity: 800, unit: "г", checked: 1 },
      { name: "пиле", quantity: 500, unit: "г", checked: 0 },
      { name: "Торбички", quantity: null, unit: null, checked: 0 },
    ]);

    expect(text).toBe(`${title}\n[x] домат — 800 г\n[ ] пиле — 500 г\n[ ] Торбички`);
  });

  it("форматира количество и мярка, включително липсващи стойности", () => {
    expect(formatGroceryQuantity(500, "г")).toBe("500 г");
    expect(formatGroceryQuantity(0.5, "г")).toBe("0,5 г");
    expect(formatGroceryQuantity(2, null)).toBe("2");
    expect(formatGroceryQuantity(null, "г")).toBe("г");
    expect(formatGroceryQuantity(null, null)).toBe("");
    expect(formatGroceryQuantity(null, "  ")).toBe("");
  });
});

describe("groupGroceryRowsByUnit", () => {
  it("групира по мярка, като грамовете са първи, а без мярка — последни", () => {
    const groups = groupGroceryRowsByUnit([
      { id: 1, unit: "бр." },
      { id: 2, unit: "г" },
      { id: 3, unit: null },
      { id: 4, unit: "г" },
    ]);

    expect(
      groups.map((group) => ({ unit: group.unit, ids: group.rows.map((row) => row.id) })),
    ).toEqual([
      { unit: "г", ids: [2, 4] },
      { unit: "бр.", ids: [1] },
      { unit: null, ids: [3] },
    ]);
  });
});

describe("ръчни артикули: ключове в settings", () => {
  it("подготвя ключ на настройката", () => {
    expect(manualGrocerySettingKey(7)).toBe("planner.manualGrocery.7");
  });

  it("чете и записва ключовете устойчиво", () => {
    expect(parseManualGroceryKeys(null)).toEqual([]);
    expect(parseManualGroceryKeys("")).toEqual([]);
    expect(parseManualGroceryKeys("не е json")).toEqual([]);
    expect(parseManualGroceryKeys('{"a":1}')).toEqual([]);
    expect(parseManualGroceryKeys('["b","a",1,"a"]')).toEqual(["b", "a", "a"]);
    expect(serializeManualGroceryKeys(["b", "a", "a"])).toBe('["a","b"]');
  });
});

describe("isValidIsoDate", () => {
  it("приема само реални ISO дати", () => {
    expect(isValidIsoDate("2027-01-04")).toBe(true);
    expect(isValidIsoDate("2027-02-30")).toBe(false);
    expect(isValidIsoDate("04.01.2027")).toBe(false);
    expect(isValidIsoDate("")).toBe(false);
    expect(isValidIsoDate("2027-1-4")).toBe(false);
  });
});

describe("averageNutrition", () => {
  it("дели сбора на броя дни", () => {
    expect(
      averageNutrition({ kcal: 700, protein_g: 70, carbs_g: 140, fat_g: 35, fiber_g: 7 }, 7),
    ).toEqual({ kcal: 100, protein_g: 10, carbs_g: 20, fat_g: 5, fiber_g: 1 });
    expect(
      averageNutrition({ kcal: 700, protein_g: 70, carbs_g: 140, fat_g: 35, fiber_g: 7 }, 0),
    ).toEqual(ZERO_NUTRITION);
  });
});

describe("buildPlannerWeekView", () => {
  function item(
    overrides: Pick<MealPlanItemRow, "id" | "date" | "meal_id"> & Partial<MealPlanItemRow>,
  ): MealPlanItemRow {
    return {
      plan_id: 1,
      recipe_id: null,
      saved_meal_id: null,
      label: "Запис",
      servings: 1,
      sort_order: 0,
      created_at: "",
      updated_at: "",
      ...overrides,
    };
  }

  const slots: MealSlotRow[] = [
    { id: 2, key: "dinner", name: "Вечеря", sort_order: 20, created_at: "" },
    { id: 1, key: "breakfast", name: "Закуска", sort_order: 10, created_at: "" },
  ];
  const goals: GoalsRow[] = [
    {
      id: 1,
      effective_from: "2027-01-01",
      calories: 2000,
      protein_g: 120,
      carbs_g: 200,
      fat_g: 70,
      created_at: "",
    },
    {
      id: 2,
      effective_from: "2027-01-05",
      calories: 1800,
      protein_g: 130,
      carbs_g: 180,
      fat_g: 60,
      created_at: "",
    },
  ];
  const recipeNutrition = new Map([
    [1, { kcal: 150, protein_g: 10, carbs_g: 15, fat_g: 5, fiber_g: 2 }],
  ]);
  const savedMealNutrition = new Map([
    [5, { kcal: 400, protein_g: 30, carbs_g: 40, fat_g: 12, fiber_g: 6 }],
  ]);

  it("подрежда храненията, смята дневните сборове и активната цел за всеки ден", () => {
    const days = buildPlannerWeekView({
      weekDates: ["2027-01-04", "2027-01-05"],
      items: [
        item({ id: 1, date: "2027-01-04", meal_id: 1, recipe_id: 1, servings: 2, sort_order: 20 }),
        item({ id: 2, date: "2027-01-04", meal_id: 1, recipe_id: 1, servings: 1, sort_order: 10 }),
        item({ id: 3, date: "2027-01-04", meal_id: 2, label: "Кафе", sort_order: 0 }),
        item({
          id: 4,
          date: "2027-01-05",
          meal_id: 2,
          saved_meal_id: 5,
          label: "Обяд за вкъщи",
          servings: 1.5,
          sort_order: 0,
        }),
      ],
      mealSlots: slots,
      recipeNames: new Map([[1, "Овесена каша"]]),
      savedMealNames: new Map([[5, "Обяд за вкъщи"]]),
      recipeNutrition,
      savedMealNutrition,
      goals,
    });

    expect(days).toHaveLength(2);
    const firstDay = days[0];
    const secondDay = days[1];
    if (!firstDay || !secondDay) {
      throw new Error("Липсват дни в резултата.");
    }

    expect(firstDay.meals.map((meal) => meal.slot.id)).toEqual([1, 2]);
    expect(firstDay.meals[0]?.items.map((view) => view.item.id)).toEqual([2, 1]);
    expect(firstDay.meals[0]?.items[0]?.name).toBe("Овесена каша");
    expect(firstDay.meals[1]?.items[0]?.kind).toBe("manual");
    expect(firstDay.meals[1]?.items[0]?.hasNutrition).toBe(false);
    expect(firstDay.itemCount).toBe(3);
    expect(firstDay.totals).toEqual({
      kcal: 450,
      protein_g: 30,
      carbs_g: 45,
      fat_g: 15,
      fiber_g: 6,
    });
    expect(firstDay.goal?.calories).toBe(2000);
    expect(firstDay.remaining?.kcal).toBe(1550);
    expect(secondDay.totals).toEqual({
      kcal: 600,
      protein_g: 45,
      carbs_g: 60,
      fat_g: 18,
      fiber_g: 9,
    });
    expect(secondDay.goal?.calories).toBe(1800);
    expect(secondDay.remaining?.kcal).toBe(1200);
    expect(secondDay.remaining?.protein_g).toBe(85);
  });

  it("маркира празен ден с нулеви сборове и без цел, ако няма активна цел", () => {
    const days = buildPlannerWeekView({
      weekDates: ["2026-12-28"],
      items: [],
      mealSlots: slots,
      recipeNames: new Map(),
      savedMealNames: new Map(),
      recipeNutrition: new Map(),
      savedMealNutrition: new Map(),
      goals,
    });

    expect(days[0]?.itemCount).toBe(0);
    expect(days[0]?.totals).toEqual(ZERO_NUTRITION);
    expect(days[0]?.goal).toBeNull();
    expect(days[0]?.remaining).toBeNull();
    expect(days[0]?.meals.every((meal) => meal.items.length === 0)).toBe(true);
  });
});
