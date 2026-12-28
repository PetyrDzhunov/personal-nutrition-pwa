import type {
  GoalsRow,
  GroceryItemRow,
  MealPlanItemRow,
  MealSlotRow,
  RecipeIngredientRow,
  RecipeRow,
  SavedMealItemRow,
  SavedMealRow,
} from "../../db/models";
import { round } from "../../lib/nutrition";

/**
 * Хранителни стойности, използвани в планера.
 * Липсващата фибри се третира като 0 при сумиране (таблицата няма задължителна стойност).
 */
export type MacroTotals = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
};

export const ZERO_NUTRITION: MacroTotals = {
  kcal: 0,
  protein_g: 0,
  carbs_g: 0,
  fat_g: 0,
  fiber_g: 0,
};

export function addNutrition(a: MacroTotals, b: MacroTotals): MacroTotals {
  return {
    kcal: round(a.kcal + b.kcal, 1),
    protein_g: round(a.protein_g + b.protein_g, 1),
    carbs_g: round(a.carbs_g + b.carbs_g, 1),
    fat_g: round(a.fat_g + b.fat_g, 1),
    fiber_g: round(a.fiber_g + b.fiber_g, 1),
  };
}

export function scaleNutrition(values: MacroTotals, factor: number): MacroTotals {
  if (!Number.isFinite(factor) || factor <= 0) {
    return { ...ZERO_NUTRITION };
  }
  return {
    kcal: round(values.kcal * factor, 1),
    protein_g: round(values.protein_g * factor, 1),
    carbs_g: round(values.carbs_g * factor, 1),
    fat_g: round(values.fat_g * factor, 1),
    fiber_g: round(values.fiber_g * factor, 1),
  };
}

export function sumNutrition(items: readonly MacroTotals[]): MacroTotals {
  return items.reduce<MacroTotals>(addNutrition, { ...ZERO_NUTRITION });
}

export function averageNutrition(total: MacroTotals, days = 7): MacroTotals {
  if (!Number.isFinite(days) || days <= 0) {
    return { ...ZERO_NUTRITION };
  }
  return scaleNutrition(total, 1 / days);
}

export type IngredientNutrition = Pick<
  RecipeIngredientRow,
  "kcal" | "protein_g" | "carbs_g" | "fat_g" | "fiber_g"
>;

/** Стойности за една порция на рецепта: сборът на съставките, разделен на броя порции. */
export function recipePerServing(
  ingredients: readonly IngredientNutrition[],
  servingsCount: number,
): MacroTotals {
  if (!Number.isFinite(servingsCount) || servingsCount <= 0) {
    return { ...ZERO_NUTRITION };
  }
  const total = sumNutrition(
    ingredients.map((ingredient) => ({
      kcal: ingredient.kcal,
      protein_g: ingredient.protein_g,
      carbs_g: ingredient.carbs_g,
      fat_g: ingredient.fat_g,
      fiber_g: ingredient.fiber_g ?? 0,
    })),
  );
  return scaleNutrition(total, 1 / servingsCount);
}

export function buildRecipeNutritionMap(
  recipes: readonly Pick<RecipeRow, "id" | "servings_count">[],
  ingredients: readonly (IngredientNutrition & Pick<RecipeIngredientRow, "recipe_id">)[],
): Map<number, MacroTotals> {
  const ingredientsByRecipe = new Map<number, IngredientNutrition[]>();
  for (const ingredient of ingredients) {
    const list = ingredientsByRecipe.get(ingredient.recipe_id) ?? [];
    list.push(ingredient);
    ingredientsByRecipe.set(ingredient.recipe_id, list);
  }
  const result = new Map<number, MacroTotals>();
  for (const recipe of recipes) {
    result.set(
      recipe.id,
      recipePerServing(ingredientsByRecipe.get(recipe.id) ?? [], recipe.servings_count),
    );
  }
  return result;
}

export type SavedMealItemNutrition = Pick<
  SavedMealItemRow,
  "kcal" | "protein_g" | "carbs_g" | "fat_g" | "fiber_g"
>;

/** Стойности на едно запазено ястие (за записаните в него порции). */
export function savedMealNutrition(items: readonly SavedMealItemNutrition[]): MacroTotals {
  return sumNutrition(
    items.map((item) => ({
      kcal: item.kcal,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
      fiber_g: item.fiber_g ?? 0,
    })),
  );
}

export function buildSavedMealNutritionMap(
  meals: readonly Pick<SavedMealRow, "id">[],
  items: readonly (SavedMealItemNutrition & Pick<SavedMealItemRow, "saved_meal_id">)[],
): Map<number, MacroTotals> {
  const itemsByMeal = new Map<number, SavedMealItemNutrition[]>();
  for (const item of items) {
    const list = itemsByMeal.get(item.saved_meal_id) ?? [];
    list.push(item);
    itemsByMeal.set(item.saved_meal_id, list);
  }
  const result = new Map<number, MacroTotals>();
  for (const meal of meals) {
    result.set(meal.id, savedMealNutrition(itemsByMeal.get(meal.id) ?? []));
  }
  return result;
}

export type PlanItemKind = "recipe" | "saved_meal" | "manual";

export type PlanItemNutrition = {
  kind: PlanItemKind;
  hasNutrition: boolean;
  nutrients: MacroTotals;
};

export type PlanItemRef = Pick<MealPlanItemRow, "recipe_id" | "saved_meal_id" | "servings">;

/**
 * Хранителни стойности на елемент от плана:
 * - рецепта: стойности за една порция × броя порции на елемента;
 * - запазено ястие: сумата на ястието (за записаните порции) × броя порции;
 * - ръчен запис (или изтрита рецепта/ястие): нула, без хранителни стойности.
 */
export function planItemNutrition(
  item: PlanItemRef,
  recipeNutrition: ReadonlyMap<number, MacroTotals>,
  savedMealNutritionMap: ReadonlyMap<number, MacroTotals>,
): PlanItemNutrition {
  if (item.recipe_id != null) {
    const perServing = recipeNutrition.get(item.recipe_id);
    if (perServing) {
      return {
        kind: "recipe",
        hasNutrition: true,
        nutrients: scaleNutrition(perServing, item.servings),
      };
    }
    return { kind: "recipe", hasNutrition: false, nutrients: { ...ZERO_NUTRITION } };
  }
  if (item.saved_meal_id != null) {
    const perMeal = savedMealNutritionMap.get(item.saved_meal_id);
    if (perMeal) {
      return {
        kind: "saved_meal",
        hasNutrition: true,
        nutrients: scaleNutrition(perMeal, item.servings),
      };
    }
    return { kind: "saved_meal", hasNutrition: false, nutrients: { ...ZERO_NUTRITION } };
  }
  return { kind: "manual", hasNutrition: false, nutrients: { ...ZERO_NUTRITION } };
}

export function planItemKind(item: Pick<MealPlanItemRow, "recipe_id" | "saved_meal_id">) {
  if (item.recipe_id != null) {
    return "recipe" as const;
  }
  if (item.saved_meal_id != null) {
    return "saved_meal" as const;
  }
  return "manual" as const;
}

export function planItemDisplayName(
  item: Pick<MealPlanItemRow, "recipe_id" | "saved_meal_id" | "label">,
  recipeNames: ReadonlyMap<number, string>,
  savedMealNames: ReadonlyMap<number, string>,
): string {
  if (item.recipe_id != null) {
    return recipeNames.get(item.recipe_id) ?? item.label;
  }
  if (item.saved_meal_id != null) {
    return savedMealNames.get(item.saved_meal_id) ?? item.label;
  }
  return item.label;
}

export type GoalLike = Pick<
  GoalsRow,
  "effective_from" | "calories" | "protein_g" | "carbs_g" | "fat_g"
>;

export function activeGoalForDate(goals: readonly GoalLike[], isoDate: string): GoalLike | null {
  let best: GoalLike | null = null;
  for (const goal of goals) {
    if (goal.effective_from > isoDate) {
      continue;
    }
    if (best == null || goal.effective_from > best.effective_from) {
      best = goal;
    }
  }
  return best;
}

export type RemainingBudget = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

/** Остатък спрямо активната цел. Може да е отрицателен, ако планът надхвърля целта. */
export function remainingAgainstGoal(
  goal: Pick<GoalsRow, "calories" | "protein_g" | "carbs_g" | "fat_g"> | null,
  planned: MacroTotals,
): RemainingBudget | null {
  if (!goal) {
    return null;
  }
  return {
    kcal: round(goal.calories - planned.kcal, 1),
    protein_g: round(goal.protein_g - planned.protein_g, 1),
    carbs_g: round(goal.carbs_g - planned.carbs_g, 1),
    fat_g: round(goal.fat_g - planned.fat_g, 1),
  };
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  return parsed.toISOString().slice(0, 10) === value;
}

// ---------------------------------------------------------------------------
// Списък за пазаруване
// ---------------------------------------------------------------------------

export function normalizeGroceryName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function normalizeGroceryUnit(unit: string | null | undefined): string {
  return (unit ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Ключ за съвпадение на продукти: нормализирано име + нормализирана мярка. */
export function groceryKey(name: string, unit: string | null | undefined): string {
  return `${normalizeGroceryName(name)}|${normalizeGroceryUnit(unit)}`;
}

export type GroceryIngredient = {
  name: string;
  grams: number;
  /** По подразбиране „г“; различните мерки никога не се преобразуват. */
  unit?: string | null;
};

export type GroceryRecipe = {
  id: number;
  servings_count: number;
  ingredients: readonly GroceryIngredient[];
};

export type GroceryAggregate = {
  key: string;
  name: string;
  quantity: number;
  unit: string;
};

/**
 * Агрегира съставките на планираните рецепти спрямо броя порции на елемента:
 * количество = recipe_ingredients.grams × (plan_item.servings / recipe.servings_count).
 * Групира по нормализирано име + мярка. Един и същ продукт с различна мярка остава отделно.
 */
export function aggregateGroceryItems(
  planItems: readonly Pick<MealPlanItemRow, "recipe_id" | "servings">[],
  recipes: readonly GroceryRecipe[],
): GroceryAggregate[] {
  const recipesById = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const buckets = new Map<string, GroceryAggregate>();

  for (const item of planItems) {
    if (item.recipe_id == null || !(item.servings > 0)) {
      continue;
    }
    const recipe = recipesById.get(item.recipe_id);
    if (!recipe || !(recipe.servings_count > 0)) {
      continue;
    }
    const factor = item.servings / recipe.servings_count;
    for (const ingredient of recipe.ingredients) {
      const name = normalizeGroceryName(ingredient.name);
      if (name === "" || !(ingredient.grams > 0)) {
        continue;
      }
      const unit = (ingredient.unit ?? "г").trim() || "г";
      const key = groceryKey(name, unit);
      const quantity = round(ingredient.grams * factor, 2);
      const existing = buckets.get(key);
      if (existing) {
        existing.quantity = round(existing.quantity + quantity, 2);
      } else {
        buckets.set(key, { key, name, quantity, unit });
      }
    }
  }

  return [...buckets.values()].sort(
    (a, b) => a.name.localeCompare(b.name, "bg-BG") || a.unit.localeCompare(b.unit, "bg-BG"),
  );
}

/**
 * Какво трябва да се направи по grocery_items, за да съответства на плана.
 * Съществуващите редове се съпоставят по name+unit (нормализирано); отметките се пазят.
 * Редове, които не са в изчислението и не са ръчно добавени, се премахват (остарели).
 */
export type GrocerySyncAction =
  | { type: "insert"; name: string; quantity: number | null; unit: string | null }
  | {
      type: "update";
      id: number;
      name: string;
      quantity: number | null;
      unit: string | null;
      checked: number;
    }
  | { type: "delete"; id: number };

type ExistingGroceryRow = Pick<GroceryItemRow, "id" | "name" | "quantity" | "unit" | "checked">;

export function planGrocerySync(
  aggregated: readonly GroceryAggregate[],
  existing: readonly ExistingGroceryRow[],
  manualKeys: Iterable<string>,
): GrocerySyncAction[] {
  const manual = new Set(manualKeys);
  const rowsByKey = new Map<string, ExistingGroceryRow[]>();
  for (const row of existing) {
    const key = groceryKey(row.name, row.unit);
    const list = rowsByKey.get(key) ?? [];
    list.push(row);
    rowsByKey.set(key, list);
  }

  const actions: GrocerySyncAction[] = [];
  const computedKeys = new Set(aggregated.map((item) => item.key));

  for (const aggregate of aggregated) {
    const rows = rowsByKey.get(aggregate.key) ?? [];
    if (rows.length === 0) {
      actions.push({
        type: "insert",
        name: aggregate.name,
        quantity: aggregate.quantity,
        unit: aggregate.unit,
      });
      continue;
    }

    const checkedRows = rows.filter((row) => row.checked === 1);
    const primary = checkedRows[0] ?? rows[0];
    if (!primary) {
      continue;
    }
    const checked = checkedRows.length > 0 ? 1 : 0;

    let quantity = aggregate.quantity;
    if (manual.has(aggregate.key)) {
      // Ръчно добавен артикул със същото име и мярка: не губим добавеното количество.
      const existingQuantity = rows.reduce<number | null>((sum, row) => {
        if (row.quantity == null) {
          return sum;
        }
        return (sum ?? 0) + row.quantity;
      }, null);
      if (existingQuantity != null) {
        quantity = round(Math.max(quantity, existingQuantity), 2);
      }
    }

    if (
      normalizeGroceryName(primary.name) !== aggregate.name ||
      normalizeGroceryUnit(primary.unit) !== normalizeGroceryUnit(aggregate.unit) ||
      (primary.unit ?? null) !== aggregate.unit ||
      primary.quantity !== quantity
    ) {
      actions.push({
        type: "update",
        id: primary.id,
        name: aggregate.name,
        quantity,
        unit: aggregate.unit,
        checked,
      });
    }

    for (const row of rows) {
      if (row.id !== primary.id) {
        // Дубликат: отметката вече е пренесена върху основния ред.
        actions.push({ type: "delete", id: row.id });
      }
    }
  }

  for (const row of existing) {
    const key = groceryKey(row.name, row.unit);
    if (computedKeys.has(key) || manual.has(key)) {
      continue;
    }
    if (!actions.some((action) => action.type === "delete" && action.id === row.id)) {
      actions.push({ type: "delete", id: row.id });
    }
  }

  return actions;
}

export type GroceryTextItem = Pick<GroceryItemRow, "name" | "quantity" | "unit" | "checked">;

/** Текст за клипборда: [ ] / [x] име — количество мярка. */
export function formatGroceryListText(title: string, items: readonly GroceryTextItem[]): string {
  const lines = [title];
  for (const item of items) {
    const mark = item.checked === 1 ? "[x]" : "[ ]";
    const quantity = formatGroceryQuantity(item.quantity, item.unit);
    lines.push(quantity ? `${mark} ${item.name} — ${quantity}` : `${mark} ${item.name}`);
  }
  return lines.join("\n");
}

/** Форматира количество + мярка (напр. „500 г“). Без количество връща само мярката (ако има). */
export function formatGroceryQuantity(
  quantity: number | null | undefined,
  unit: string | null | undefined,
): string {
  const trimmedUnit = (unit ?? "").trim();
  if (quantity == null || Number.isNaN(quantity)) {
    return trimmedUnit;
  }
  const formatted = quantity.toLocaleString("bg-BG", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return trimmedUnit ? `${formatted} ${trimmedUnit}` : formatted;
}

export function groupGroceryRowsByUnit<T extends { unit: string | null }>(
  rows: readonly T[],
): Array<{ unit: string | null; key: string; rows: T[] }> {
  const groups = new Map<string, { unit: string | null; key: string; rows: T[] }>();
  for (const row of rows) {
    const key = normalizeGroceryUnit(row.unit);
    const existing = groups.get(key);
    const displayUnit = row.unit?.trim() ? row.unit.trim() : null;
    if (existing) {
      existing.rows.push(row);
    } else {
      groups.set(key, { unit: displayUnit, key, rows: [row] });
    }
  }
  return [...groups.values()].sort((a, b) => {
    if (a.key === "г") {
      return -1;
    }
    if (b.key === "г") {
      return 1;
    }
    if (a.key === "") {
      return 1;
    }
    if (b.key === "") {
      return -1;
    }
    return (a.unit ?? "").localeCompare(b.unit ?? "", "bg-BG");
  });
}

// ---------------------------------------------------------------------------
// Ръчни артикули в списъка за пазаруване
// ---------------------------------------------------------------------------

export function manualGrocerySettingKey(planId: number): string {
  return `planner.manualGrocery.${planId}`;
}

export function parseManualGroceryKeys(value: string | null | undefined): string[] {
  if (!value) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

export function serializeManualGroceryKeys(keys: Iterable<string>): string {
  return JSON.stringify([...new Set(keys)].sort());
}

// ---------------------------------------------------------------------------
// Изгледи за седмицата
// ---------------------------------------------------------------------------

export type PlannerItemView = {
  item: MealPlanItemRow;
  name: string;
  kind: PlanItemKind;
  nutrients: MacroTotals;
  hasNutrition: boolean;
};

export type PlannerMealView = {
  slot: MealSlotRow;
  items: PlannerItemView[];
};

export type PlannerDayView = {
  date: string;
  totals: MacroTotals;
  goal: GoalLike | null;
  remaining: RemainingBudget | null;
  meals: PlannerMealView[];
  itemCount: number;
};

export function buildPlannerItemView(
  item: MealPlanItemRow,
  recipeNames: ReadonlyMap<number, string>,
  savedMealNames: ReadonlyMap<number, string>,
  recipeNutrition: ReadonlyMap<number, MacroTotals>,
  savedMealNutritionMap: ReadonlyMap<number, MacroTotals>,
): PlannerItemView {
  const nutrition = planItemNutrition(item, recipeNutrition, savedMealNutritionMap);
  return {
    item,
    name: planItemDisplayName(item, recipeNames, savedMealNames),
    kind: nutrition.kind,
    nutrients: nutrition.nutrients,
    hasNutrition: nutrition.hasNutrition,
  };
}

export function buildPlannerWeekView(input: {
  weekDates: readonly string[];
  items: readonly MealPlanItemRow[];
  mealSlots: readonly MealSlotRow[];
  recipeNames: ReadonlyMap<number, string>;
  savedMealNames: ReadonlyMap<number, string>;
  recipeNutrition: ReadonlyMap<number, MacroTotals>;
  savedMealNutrition: ReadonlyMap<number, MacroTotals>;
  goals: readonly GoalsRow[];
}): PlannerDayView[] {
  const slots = [...input.mealSlots].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);

  return input.weekDates.map((date) => {
    const dayItems = input.items.filter((item) => item.date === date);
    const meals = slots.map((slot) => ({
      slot,
      items: dayItems
        .filter((item) => item.meal_id === slot.id)
        .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
        .map((item) =>
          buildPlannerItemView(
            item,
            input.recipeNames,
            input.savedMealNames,
            input.recipeNutrition,
            input.savedMealNutrition,
          ),
        ),
    }));
    const totals = sumNutrition(meals.flatMap((meal) => meal.items.map((item) => item.nutrients)));
    const goal = activeGoalForDate(input.goals, date);
    return {
      date,
      totals,
      goal,
      remaining: remainingAgainstGoal(goal, totals),
      meals,
      itemCount: dayItems.length,
    };
  });
}
