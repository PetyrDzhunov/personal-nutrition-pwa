import { isValid, parse } from "date-fns";
import type {
  DiaryEntryRow,
  FoodRow,
  RecipeIngredientRow,
  RecipeRow,
  SavedMealItemRow,
  SavedMealRow,
} from "../../db/models";
import {
  formatNutrient,
  type MacroValues,
  type Per100Values,
  round,
  scaleNutrients,
  sumNutrients,
} from "../../lib/nutrition";

export type DiarySnapshot = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sugars_g: number | null;
  sodium_mg: number | null;
};

export type DayTotals = DiarySnapshot;

export type NewDiaryEntry = {
  date: string;
  mealId: number;
  sourceType: DiaryEntryRow["source_type"];
  sourceId: number | null;
  label: string;
  details: string | null;
  servings: number;
  grams: number | null;
  snapshot: DiarySnapshot;
};

export type QuantityEdit = {
  servings: number;
  grams: number | null;
  snapshot: DiarySnapshot;
};

export type DayAggregate = {
  date: string;
  hasEntries: boolean;
  totals: DayTotals;
};

export type NumericParseResult = { ok: true; value: number | null } | { ok: false; error: string };

export type RequiredNumericParseResult = { ok: true; value: number } | { ok: false; error: string };

export const ENTRY_TYPE_LABEL: Record<DiaryEntryRow["source_type"], string> = {
  food: "Храна",
  recipe: "Рецепта",
  saved_meal: "Ястие",
  quick_add: "Бързо добавяне",
};

export const EMPTY_DAY_TOTALS: DayTotals = {
  kcal: 0,
  protein_g: 0,
  carbs_g: 0,
  fat_g: 0,
  fiber_g: null,
  sugars_g: null,
  sodium_mg: null,
};

const EMPTY_MACROS: MacroValues = {
  kcal: 0,
  protein_g: 0,
  carbs_g: 0,
  fat_g: 0,
  fiber_g: null,
  sugars_g: null,
  sodium_mg: null,
};

export function formatAmount(
  value: number | null | undefined,
  decimals: number,
  unit: string,
): string {
  if (value == null || Number.isNaN(value)) {
    return "—";
  }
  return `${formatNutrient(value, decimals)} ${unit}`;
}

export function per100FromFood(food: FoodRow): Per100Values {
  return {
    kcal_100g: food.kcal_100g,
    protein_100g: food.protein_100g,
    carbs_100g: food.carbs_100g,
    fat_100g: food.fat_100g,
    fiber_100g: food.fiber_100g,
    sugars_100g: food.sugars_100g,
    sodium_100g: food.sodium_100g,
  };
}

export function entrySnapshot(entry: DiaryEntryRow): DiarySnapshot {
  return {
    kcal: entry.kcal,
    protein_g: entry.protein_g,
    carbs_g: entry.carbs_g,
    fat_g: entry.fat_g,
    fiber_g: entry.fiber_g,
    sugars_g: entry.sugars_g,
    sodium_mg: entry.sodium_mg,
  };
}

export function snapshotFromNutrients(nutrients: MacroValues): DiarySnapshot {
  return {
    kcal: nutrients.kcal,
    protein_g: nutrients.protein_g,
    carbs_g: nutrients.carbs_g,
    fat_g: nutrients.fat_g,
    fiber_g: nutrients.fiber_g,
    sugars_g: nutrients.sugars_g,
    sodium_mg: nutrients.sodium_mg,
  };
}

export function totalsFromEntries(entries: DiaryEntryRow[]): DayTotals {
  const total = sumNutrients(entries.map(entrySnapshot));
  return {
    kcal: total.kcal,
    protein_g: total.protein_g,
    carbs_g: total.carbs_g,
    fat_g: total.fat_g,
    fiber_g: total.fiber_g,
    sugars_g: total.sugars_g,
    sodium_mg: total.sodium_mg,
  };
}

export function weeklyTotals(dates: string[], entries: DiaryEntryRow[]): DayAggregate[] {
  const grouped = new Map<string, DiaryEntryRow[]>();
  for (const entry of entries) {
    const dayEntries = grouped.get(entry.date);
    if (dayEntries) {
      dayEntries.push(entry);
    } else {
      grouped.set(entry.date, [entry]);
    }
  }
  return dates.map((date) => {
    const dayEntries = grouped.get(date) ?? [];
    return {
      date,
      hasEntries: dayEntries.length > 0,
      totals: dayEntries.length > 0 ? totalsFromEntries(dayEntries) : { ...EMPTY_DAY_TOTALS },
    };
  });
}

export function buildFoodDetails(brand: string | null, portion: string | null): string | null {
  const parts = [brand?.trim(), portion?.trim()].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function buildFoodEntry(input: {
  date: string;
  mealId: number;
  food: FoodRow;
  nutrients: MacroValues;
  servings: number;
  grams: number;
  portionLabel: string | null;
}): NewDiaryEntry {
  return {
    date: input.date,
    mealId: input.mealId,
    sourceType: "food",
    sourceId: input.food.id,
    label: input.food.name,
    details: buildFoodDetails(input.food.brand, input.portionLabel),
    servings: round(input.servings, 2),
    grams: round(input.grams, 2),
    snapshot: snapshotFromNutrients(input.nutrients),
  };
}

export function recipePerServing(
  recipe: Pick<RecipeRow, "servings_count">,
  ingredients: RecipeIngredientRow[],
): MacroValues {
  if (!Number.isFinite(recipe.servings_count) || recipe.servings_count <= 0) {
    return { ...EMPTY_MACROS };
  }
  const total = sumNutrients(
    ingredients.map((ingredient) => ({
      kcal: ingredient.kcal,
      protein_g: ingredient.protein_g,
      carbs_g: ingredient.carbs_g,
      fat_g: ingredient.fat_g,
      fiber_g: ingredient.fiber_g,
      sugars_g: null,
      sodium_mg: null,
    })),
  );
  return scaleNutrients(total, 1 / recipe.servings_count);
}

export function savedMealTotals(items: SavedMealItemRow[]): MacroValues {
  return sumNutrients(
    items.map((item) => ({
      kcal: item.kcal,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
      fiber_g: item.fiber_g,
      sugars_g: null,
      sodium_mg: null,
    })),
  );
}

export function buildRecipeEntry(input: {
  date: string;
  mealId: number;
  recipe: RecipeRow;
  perServing: MacroValues;
  servings: number;
}): NewDiaryEntry {
  const servings = round(input.servings, 2);
  return {
    date: input.date,
    mealId: input.mealId,
    sourceType: "recipe",
    sourceId: input.recipe.id,
    label: input.recipe.name,
    details: `${formatNutrient(servings, 2)} порц.`,
    servings,
    grams: null,
    snapshot: snapshotFromNutrients(scaleNutrients(input.perServing, servings)),
  };
}

export function buildSavedMealEntry(input: {
  date: string;
  mealId: number;
  meal: SavedMealRow;
  totals: MacroValues;
  servings: number;
}): NewDiaryEntry {
  const servings = round(input.servings, 2);
  return {
    date: input.date,
    mealId: input.mealId,
    sourceType: "saved_meal",
    sourceId: input.meal.id,
    label: input.meal.name,
    details: `${formatNutrient(servings, 2)} ястия`,
    servings,
    grams: null,
    snapshot: snapshotFromNutrients(scaleNutrients(input.totals, servings)),
  };
}

export function quantityEdit(
  entry: DiaryEntryRow,
  input: { mode: "grams" | "servings"; value: number },
): QuantityEdit {
  const snapshot = entrySnapshot(entry);
  if (
    input.mode === "grams" &&
    entry.source_type === "food" &&
    entry.grams != null &&
    entry.grams > 0
  ) {
    const grams = round(input.value, 2);
    const factor = grams / entry.grams;
    return {
      servings: round(entry.servings * factor, 4),
      grams,
      snapshot: snapshotFromNutrients(scaleNutrients(snapshot, factor)),
    };
  }
  const servings = round(input.value, 2);
  const factor = servings / entry.servings;
  return {
    servings,
    grams: entry.grams == null ? null : round(entry.grams * factor, 2),
    snapshot: snapshotFromNutrients(scaleNutrients(snapshot, factor)),
  };
}

export function quickAddSnapshot(values: {
  kcal: number;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  sugars_g: number | null;
  sodium_mg: number | null;
}): DiarySnapshot {
  return {
    kcal: round(values.kcal, 2),
    protein_g: round(values.protein_g ?? 0, 2),
    carbs_g: round(values.carbs_g ?? 0, 2),
    fat_g: round(values.fat_g ?? 0, 2),
    fiber_g: values.fiber_g == null ? null : round(values.fiber_g, 2),
    sugars_g: values.sugars_g == null ? null : round(values.sugars_g, 2),
    sodium_mg: values.sodium_mg == null ? null : round(values.sodium_mg, 2),
  };
}

function normalizeNumberText(value: string): string {
  return value.trim().replace(",", ".");
}

export function parseOptionalNonNegative(value: string, fieldLabel: string): NumericParseResult {
  const normalized = normalizeNumberText(value);
  if (normalized === "") {
    return { ok: true, value: null };
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: `${fieldLabel}: въведи валидно число.` };
  }
  if (parsed < 0) {
    return { ok: false, error: `${fieldLabel}: стойността не може да е отрицателна.` };
  }
  return { ok: true, value: round(parsed, 2) };
}

export function parseRequiredNonNegative(
  value: string,
  fieldLabel: string,
): RequiredNumericParseResult {
  const optional = parseOptionalNonNegative(value, fieldLabel);
  if (!optional.ok) {
    return optional;
  }
  if (optional.value == null) {
    return { ok: false, error: `${fieldLabel}: полето е задължително.` };
  }
  return { ok: true, value: optional.value };
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  return isValid(parse(value, "yyyy-MM-dd", new Date()));
}

export function errorMessage(error: unknown, fallback = "Неочаквана грешка."): string {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message;
  }
  return fallback;
}
