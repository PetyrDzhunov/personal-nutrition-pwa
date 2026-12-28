import { describe, expect, it } from "vitest";
import {
  buildSuggestionRecipes,
  SUGGESTION_MESSAGES,
  type SuggestionBudget,
  type SuggestionRecipe,
  suggestRecipesForDay,
} from "./suggestions";

function recipe(
  id: number,
  kcal: number,
  protein_g: number,
  overrides: Partial<SuggestionRecipe> = {},
): SuggestionRecipe {
  return {
    id,
    name: `Рецепта ${id}`,
    kcal,
    protein_g,
    carbs_g: 20,
    fat_g: 5,
    fiber_g: 3,
    ...overrides,
  };
}

function budget(kcal: number, protein_g = 50): SuggestionBudget {
  return { kcal, protein_g, carbs_g: 100, fat_g: 50 };
}

describe("suggestRecipesForDay", () => {
  it("връща ясно съобщение, когато няма лични рецепти", () => {
    const result = suggestRecipesForDay({
      recipes: [],
      remaining: budget(500),
      usedRecipeIds: [],
    });

    expect(result.suggestions).toEqual([]);
    expect(result.reason).toBe("no_recipes");
    expect(result.message).toBe(SUGGESTION_MESSAGES.no_recipes);
    expect(result.message).toContain("Няма достатъчно подходящи рецепти");
    expect(result.remaining).toEqual(budget(500));
  });

  it("пренебрегва рецепти без име или без положителни калории", () => {
    const result = suggestRecipesForDay({
      recipes: [recipe(1, 0, 10), recipe(2, -100, 10), recipe(3, 200, 10, { name: "   " })],
      remaining: budget(500),
      usedRecipeIds: [],
    });

    expect(result.reason).toBe("no_recipes");
    expect(result.suggestions).toEqual([]);
  });

  it("връща причина, когато не остават калории за деня", () => {
    const zero = suggestRecipesForDay({
      recipes: [recipe(1, 100, 10)],
      remaining: budget(0),
      usedRecipeIds: [],
    });
    const negative = suggestRecipesForDay({
      recipes: [recipe(1, 100, 10)],
      remaining: budget(-200),
      usedRecipeIds: [],
    });

    expect(zero.reason).toBe("no_remaining");
    expect(zero.message).toBe(SUGGESTION_MESSAGES.no_remaining);
    expect(zero.suggestions).toEqual([]);
    expect(negative.reason).toBe("no_remaining");
  });

  it("приема рецепта до 10% над остатъка и отхвърля всичко над толеранса", () => {
    const result = suggestRecipesForDay({
      recipes: [
        recipe(1, 550, 55, { name: "Точно 110%" }),
        recipe(2, 551, 55.1, { name: "Над 110%" }),
      ],
      remaining: budget(500, 50),
      usedRecipeIds: [],
    });

    expect(result.suggestions.map((suggestion) => suggestion.recipeId)).toEqual([1]);
    expect(result.reason).toBeNull();
    expect(result.message).toBeNull();
  });

  it("подрежда по близост на протеин/калории до остатъка, после по протеин", () => {
    const result = suggestRecipesForDay({
      recipes: [
        recipe(2, 200, 40), // 0.20 — далеч
        recipe(3, 200, 10), // 0.05 — близо
        recipe(1, 200, 20), // 0.10 — точно
      ],
      remaining: budget(600, 60),
      usedRecipeIds: [],
    });

    expect(result.suggestions.map((suggestion) => suggestion.recipeId)).toEqual([1, 3, 2]);
    expect(result.remaining).toEqual({
      kcal: 0,
      protein_g: -10,
      carbs_g: 40,
      fat_g: 35,
    });
    const first = result.suggestions[0];
    expect(first).toMatchObject({
      recipeId: 1,
      name: "Рецепта 1",
      kcal: 200,
      protein_g: 20,
      carbs_g: 20,
      fat_g: 5,
      fiber_g: 3,
    });
  });

  it("при равни разстояния подрежда по намаляващ протеин, после по име", () => {
    const byProtein = suggestRecipesForDay({
      recipes: [
        recipe(1, 200, 30, { name: "Алфа" }), // 0.15
        recipe(2, 400, 60, { name: "Бета" }), // 0.15, повече протеин
      ],
      remaining: budget(1000, 100),
      usedRecipeIds: [],
    });
    expect(byProtein.suggestions.map((suggestion) => suggestion.recipeId)).toEqual([2, 1]);

    const byName = suggestRecipesForDay({
      recipes: [recipe(3, 200, 20, { name: "Бета" }), recipe(4, 200, 20, { name: "Алфа" })],
      remaining: budget(500, 50),
      usedRecipeIds: [],
    });
    expect(byName.suggestions.map((suggestion) => suggestion.recipeId)).toEqual([4, 3]);
  });

  it("не повтаря вече използвани рецепти и не дублира предложения", () => {
    const recipes = [
      recipe(1, 300, 30, { name: "А" }),
      recipe(2, 250, 25, { name: "Б" }),
      recipe(3, 200, 20, { name: "В" }),
      recipe(4, 100, 10, { name: "Г" }),
    ];
    const result = suggestRecipesForDay({
      recipes,
      remaining: budget(500, 50),
      usedRecipeIds: [2],
    });

    expect(result.reason).toBeNull();
    expect(result.suggestions.map((suggestion) => suggestion.recipeId)).toEqual([1, 3]);
    expect(result.suggestions.some((suggestion) => suggestion.recipeId === 2)).toBe(false);
    expect(new Set(result.suggestions.map((suggestion) => suggestion.recipeId)).size).toBe(
      result.suggestions.length,
    );
  });

  it("greedy пропуска рецепта, която вече не се побира, и продължава с по-малка", () => {
    const result = suggestRecipesForDay({
      recipes: [recipe(1, 400, 40), recipe(2, 300, 30), recipe(3, 200, 20), recipe(4, 100, 10)],
      remaining: budget(500, 50),
      usedRecipeIds: [],
    });

    // 400 влиза (остават 100); 300 и 200 не се побират в 100 + 10% толеранс; 100 влиза.
    expect(result.suggestions.map((suggestion) => suggestion.recipeId)).toEqual([1, 4]);
    expect(result.remaining.kcal).toBe(0);
  });

  it("не надхвърля остатъка + толеранса с общата сума на избраните", () => {
    const result = suggestRecipesForDay({
      recipes: [recipe(1, 400, 40), recipe(2, 400, 40), recipe(3, 300, 30), recipe(4, 300, 30)],
      remaining: budget(1000, 100),
      usedRecipeIds: [],
    });

    const totalKcal = result.suggestions.reduce((sum, suggestion) => sum + suggestion.kcal, 0);
    expect(result.suggestions.length).toBeGreaterThan(0);
    expect(totalKcal).toBeLessThanOrEqual(1100 + 1e-9);
    expect(result.remaining.kcal).toBeGreaterThanOrEqual(-100 - 1e-9);
  });

  it("връща all_used, когато всички подходящи рецепти вече са в деня", () => {
    const result = suggestRecipesForDay({
      recipes: [recipe(1, 300, 30), recipe(2, 1000, 100)],
      remaining: budget(500),
      usedRecipeIds: [1],
    });

    expect(result.suggestions).toEqual([]);
    expect(result.reason).toBe("all_used");
    expect(result.message).toBe(SUGGESTION_MESSAGES.all_used);
  });

  it("връща none_fit, когато нищо не се побира в остатъка", () => {
    const result = suggestRecipesForDay({
      recipes: [recipe(1, 600, 30), recipe(2, 1000, 100)],
      remaining: budget(500),
      usedRecipeIds: [],
    });

    expect(result.suggestions).toEqual([]);
    expect(result.reason).toBe("none_fit");
    expect(result.message).toBe(SUGGESTION_MESSAGES.none_fit);
    expect(result.message).toContain("Няма достатъчно подходящи рецепти");
  });

  it("дава един и същ резултат независимо от реда на входните рецепти", () => {
    const recipes = [
      recipe(1, 200, 20),
      recipe(2, 250, 25),
      recipe(3, 150, 15),
      recipe(4, 100, 10),
    ];
    const remaining = budget(800, 80);

    const forward = suggestRecipesForDay({ recipes, remaining, usedRecipeIds: [] });
    const reversed = suggestRecipesForDay({
      recipes: [...recipes].reverse(),
      remaining,
      usedRecipeIds: [],
    });

    expect(reversed.suggestions).toEqual(forward.suggestions);
    expect(reversed.remaining).toEqual(forward.remaining);
  });

  it("не променя входния бюджет", () => {
    const remaining = budget(500, 50);
    suggestRecipesForDay({
      recipes: [recipe(1, 300, 30)],
      remaining,
      usedRecipeIds: [],
    });

    expect(remaining).toEqual({ kcal: 500, protein_g: 50, carbs_g: 100, fat_g: 50 });
  });
});

describe("buildSuggestionRecipes", () => {
  it("пропуска рецепти без изчислени стойности и копира макросите", () => {
    const result = buildSuggestionRecipes(
      [
        { id: 1, name: "Овесена каша" },
        { id: 2, name: "Без съставки" },
      ],
      new Map([[1, { kcal: 200, protein_g: 10, carbs_g: 30, fat_g: 5, fiber_g: 4 }]]),
    );

    expect(result).toEqual([
      {
        id: 1,
        name: "Овесена каша",
        kcal: 200,
        protein_g: 10,
        carbs_g: 30,
        fat_g: 5,
        fiber_g: 4,
      },
    ]);
  });

  it("връща празен списък без рецепти", () => {
    expect(buildSuggestionRecipes([], new Map())).toEqual([]);
  });
});
