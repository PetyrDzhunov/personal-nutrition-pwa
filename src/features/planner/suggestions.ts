import { round } from "../../lib/nutrition";
import type { MacroTotals } from "./calculations";

/**
 * Детерминиран помощник за попълване на плана.
 * Без AI, без външни заявки — само аритметика върху личните рецепти.
 */

export const SUGGESTION_KCAL_TOLERANCE = 0.1;

export type SuggestionRecipe = {
  id: number;
  name: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
};

export type SuggestionBudget = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

export type DaySuggestion = {
  recipeId: number;
  name: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
};

export type SuggestionReason = "no_recipes" | "no_remaining" | "all_used" | "none_fit";

export type SuggestionResult = {
  suggestions: DaySuggestion[];
  /** Ясна причина, когато няма предложения; null при успех. */
  reason: SuggestionReason | null;
  /** Готово за показване българско съобщение; null при успех. */
  message: string | null;
  /** Остатък след greedy избора (може да е леко отрицателен в рамките на толеранса). */
  remaining: SuggestionBudget;
};

export const SUGGESTION_MESSAGES: Record<SuggestionReason, string> = {
  no_recipes:
    "Няма достатъчно подходящи рецепти: няма лични рецепти с име, съставки и калории за порция.",
  no_remaining:
    "Няма достатъчно подходящи рецепти: за този ден не остават калории. Ако желаеш, намали или премахни порции от плана.",
  all_used:
    "Няма достатъчно подходящи рецепти: всички, които се побират в остатъка, вече са в плана за деня.",
  none_fit: "Няма достатъчно подходящи рецепти, които да се побират в оставащите калории.",
};

/** Превръща рецептите и изчислените им стойности за порция в списък за помощника. */
export function buildSuggestionRecipes(
  recipes: readonly { id: number; name: string }[],
  nutritionByRecipe: ReadonlyMap<number, MacroTotals>,
): SuggestionRecipe[] {
  const result: SuggestionRecipe[] = [];
  for (const recipe of recipes) {
    const nutrition = nutritionByRecipe.get(recipe.id);
    if (!nutrition) {
      continue;
    }
    result.push({
      id: recipe.id,
      name: recipe.name,
      kcal: nutrition.kcal,
      protein_g: nutrition.protein_g,
      carbs_g: nutrition.carbs_g,
      fat_g: nutrition.fat_g,
      fiber_g: nutrition.fiber_g,
    });
  }
  return result;
}

function roundBudget(budget: SuggestionBudget): SuggestionBudget {
  return {
    kcal: round(budget.kcal, 1),
    protein_g: round(budget.protein_g, 1),
    carbs_g: round(budget.carbs_g, 1),
    fat_g: round(budget.fat_g, 1),
  };
}

/**
 * Предлага рецепти за деня:
 * 1. Филтър: kcal/порция > 0 и kcal/порция <= оставащи калории × (1 + 10%).
 * 2. Без вече използвани рецепти (usedRecipeIds).
 * 3. Детерминирано сортиране: най-близко съотношение протеин/kcal до оставащото,
 *    после по-висок протеин, после име (bg) и id.
 * 4. Greedy избор: рецепта се добавя само ако се побира в текущия остатък
 *    (калории + фиксиран толеранс 10% от първоначалния остатък), после остатъкът се намалява.
 * Връща ясна причина и съобщение, ако няма нито едно предложение.
 */
export function suggestRecipesForDay(input: {
  recipes: readonly SuggestionRecipe[];
  remaining: SuggestionBudget;
  usedRecipeIds: Iterable<number>;
}): SuggestionResult {
  const used = new Set(input.usedRecipeIds);
  const initialRemaining = roundBudget(input.remaining);
  const recipesWithValues = input.recipes.filter(
    (recipe) =>
      Number.isFinite(recipe.kcal) &&
      recipe.kcal > 0 &&
      Number.isFinite(recipe.protein_g) &&
      Number.isFinite(recipe.carbs_g) &&
      Number.isFinite(recipe.fat_g) &&
      recipe.name.trim() !== "",
  );

  const fail = (reason: SuggestionReason): SuggestionResult => ({
    suggestions: [],
    reason,
    message: SUGGESTION_MESSAGES[reason],
    remaining: { ...initialRemaining },
  });

  if (recipesWithValues.length === 0) {
    return fail("no_recipes");
  }
  if (!(initialRemaining.kcal > 0)) {
    return fail("no_remaining");
  }

  const toleranceKcal = Math.max(0, initialRemaining.kcal) * SUGGESTION_KCAL_TOLERANCE;
  const fitting = recipesWithValues.filter(
    (recipe) => recipe.kcal <= initialRemaining.kcal + toleranceKcal + 1e-9,
  );
  const candidates = fitting.filter((recipe) => !used.has(recipe.id));
  if (candidates.length === 0) {
    return fail(fitting.length > 0 ? "all_used" : "none_fit");
  }

  const targetProteinDensity =
    initialRemaining.kcal > 0 ? Math.max(0, initialRemaining.protein_g) / initialRemaining.kcal : 0;

  const sorted = [...candidates].sort((a, b) => {
    const densityA = a.protein_g / a.kcal;
    const densityB = b.protein_g / b.kcal;
    const distanceA = Math.abs(densityA - targetProteinDensity);
    const distanceB = Math.abs(densityB - targetProteinDensity);
    if (Math.abs(distanceA - distanceB) > 1e-9) {
      return distanceA - distanceB;
    }
    if (Math.abs(b.protein_g - a.protein_g) > 1e-9) {
      return b.protein_g - a.protein_g;
    }
    const nameOrder = a.name.localeCompare(b.name, "bg-BG");
    if (nameOrder !== 0) {
      return nameOrder;
    }
    return a.id - b.id;
  });

  const suggestions: DaySuggestion[] = [];
  const pickedIds = new Set<number>();
  let left = { ...initialRemaining };

  for (const recipe of sorted) {
    if (pickedIds.has(recipe.id)) {
      continue;
    }
    if (recipe.kcal > left.kcal + toleranceKcal + 1e-9) {
      continue;
    }
    pickedIds.add(recipe.id);
    suggestions.push({
      recipeId: recipe.id,
      name: recipe.name,
      kcal: recipe.kcal,
      protein_g: recipe.protein_g,
      carbs_g: recipe.carbs_g,
      fat_g: recipe.fat_g,
      fiber_g: recipe.fiber_g ?? 0,
    });
    left = {
      kcal: round(left.kcal - recipe.kcal, 1),
      protein_g: round(left.protein_g - recipe.protein_g, 1),
      carbs_g: round(left.carbs_g - recipe.carbs_g, 1),
      fat_g: round(left.fat_g - recipe.fat_g, 1),
    };
  }

  if (suggestions.length === 0) {
    return fail("none_fit");
  }

  return {
    suggestions,
    reason: null,
    message: null,
    remaining: roundBudget(left),
  };
}
