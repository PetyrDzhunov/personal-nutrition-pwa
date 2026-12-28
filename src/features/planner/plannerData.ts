import { dbBatch, dbExecute, dbQuery } from "../../db/client";
import type {
  GroceryItemRow,
  MealPlanItemRow,
  RecipeIngredientRow,
  RecipeRow,
} from "../../db/models";
import type { BatchStatement } from "../../db/types";
import { formatDisplayDate, startOfIsoWeek } from "../../lib/dates";
import { round } from "../../lib/nutrition";
import {
  aggregateGroceryItems,
  type GroceryAggregate,
  type GroceryIngredient,
  type GroceryRecipe,
  type GrocerySyncAction,
  groceryKey,
  manualGrocerySettingKey,
  parseManualGroceryKeys,
  planGrocerySync,
  serializeManualGroceryKeys,
} from "./calculations";

/**
 * Слой за връзка с локалната база за планера.
 * Всички заявки минават през dbQuery / dbExecute / dbBatch.
 */

function planNameForWeek(weekStart: string): string {
  return `План за седмицата от ${formatDisplayDate(weekStart)}`;
}

function ensurePlanStatement(weekStart: string): BatchStatement {
  return {
    sql: "INSERT INTO meal_plans (name, start_date) VALUES (?, ?) ON CONFLICT(start_date) DO NOTHING",
    params: [planNameForWeek(weekStart), weekStart],
  };
}

const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

let writeQueue: Promise<void> = Promise.resolve();

/**
 * Сериализира записите в планера, за да не се застъпват автоматичното преизграждане
 * на списъка за пазаруване и редакциите на плана.
 */
function enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
  const result = writeQueue.then(operation, operation);
  writeQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

/** Намира или създава плана за седмицата, започваща на weekStart (ISO понеделник). */
async function ensurePlanForWeekInternal(weekStart: string): Promise<number> {
  await dbExecute(
    "INSERT INTO meal_plans (name, start_date) VALUES (?, ?) ON CONFLICT(start_date) DO NOTHING",
    [planNameForWeek(weekStart), weekStart],
  );
  const [plan] = await dbQuery<{ id: number }>("SELECT id FROM meal_plans WHERE start_date = ?", [
    weekStart,
  ]);
  if (!plan) {
    throw new Error("Не успяхме да създадем план за седмицата.");
  }
  return plan.id;
}

export type NewPlanItemInput = {
  date: string;
  mealId: number;
  recipeId: number | null;
  savedMealId: number | null;
  label: string;
  servings: number;
};

/** Добавя елемент, като при нужда създава плана за неговата седмица. */
async function addPlanItemInternal(input: NewPlanItemInput): Promise<void> {
  const weekStart = startOfIsoWeek(input.date);
  await dbBatch([
    ensurePlanStatement(weekStart),
    {
      sql: `INSERT INTO meal_plan_items
              (plan_id, date, meal_id, recipe_id, saved_meal_id, label, servings, sort_order)
            SELECT p.id, ?, ?, ?, ?, ?, ?,
                   COALESCE((
                     SELECT MAX(i.sort_order) FROM meal_plan_items i
                     WHERE i.plan_id = p.id AND i.date = ? AND i.meal_id = ?
                   ), 0) + 10
            FROM meal_plans p
            WHERE p.start_date = ?`,
      params: [
        input.date,
        input.mealId,
        input.recipeId,
        input.savedMealId,
        input.label,
        input.servings,
        input.date,
        input.mealId,
        weekStart,
      ],
    },
  ]);
  const [plan] = await dbQuery<{ id: number }>("SELECT id FROM meal_plans WHERE start_date = ?", [
    weekStart,
  ]);
  if (plan) {
    await syncGroceryForPlanInternal(plan.id);
  }
}

export type UpdatePlanItemInput = {
  id: number;
  date: string;
  mealId: number;
  recipeId: number | null;
  savedMealId: number | null;
  label: string;
  servings: number;
};

/**
 * Обновява елемент. Ако датата е в друга седмица, елементът се премества
 * в плана на новата седмица (при нужда планът се създава).
 */
async function updatePlanItemInternal(input: UpdatePlanItemInput): Promise<void> {
  const [current] = await dbQuery<{ plan_id: number }>(
    "SELECT plan_id FROM meal_plan_items WHERE id = ?",
    [input.id],
  );
  if (!current) {
    throw new Error("Елементът вече не съществува в плана.");
  }
  const weekStart = startOfIsoWeek(input.date);
  await dbBatch([
    ensurePlanStatement(weekStart),
    {
      sql: `UPDATE meal_plan_items
            SET plan_id = (SELECT id FROM meal_plans WHERE start_date = ?),
                date = ?, meal_id = ?, recipe_id = ?, saved_meal_id = ?, label = ?, servings = ?,
                updated_at = ${NOW_SQL}
            WHERE id = ?`,
      params: [
        weekStart,
        input.date,
        input.mealId,
        input.recipeId,
        input.savedMealId,
        input.label,
        input.servings,
        input.id,
      ],
    },
  ]);
  const [newPlan] = await dbQuery<{ id: number }>(
    "SELECT id FROM meal_plans WHERE start_date = ?",
    [weekStart],
  );
  await syncGroceryForPlanInternal(current.plan_id);
  if (newPlan && newPlan.id !== current.plan_id) {
    await syncGroceryForPlanInternal(newPlan.id);
  }
}

async function removePlanItemInternal(
  item: Pick<MealPlanItemRow, "id" | "plan_id">,
): Promise<void> {
  await dbExecute("DELETE FROM meal_plan_items WHERE id = ?", [item.id]);
  await syncGroceryForPlanInternal(item.plan_id);
}

export type SwapEndpoints = Pick<MealPlanItemRow, "id" | "date" | "meal_id" | "sort_order">;

/** Разменя date, meal_id и sort_order на два елемента от плана. */
async function swapPlanItemsInternal(a: SwapEndpoints, b: SwapEndpoints): Promise<void> {
  if (a.id === b.id) {
    return;
  }
  await dbBatch([
    {
      sql: `UPDATE meal_plan_items
            SET date = ?, meal_id = ?, sort_order = ?, updated_at = ${NOW_SQL}
            WHERE id = ?`,
      params: [b.date, b.meal_id, b.sort_order, a.id],
    },
    {
      sql: `UPDATE meal_plan_items
            SET date = ?, meal_id = ?, sort_order = ?, updated_at = ${NOW_SQL}
            WHERE id = ?`,
      params: [a.date, a.meal_id, a.sort_order, b.id],
    },
  ]);
}

export type CopyPlanDayInput = {
  sourcePlanId: number;
  sourceDate: string;
  targetDate: string;
};

/**
 * Копира всички елементи от sourceDate в targetDate (може и в друга седмица).
 * Копират се recipe_id, saved_meal_id, label, servings и sort_order.
 * Ако целевият план не съществува, се създава.
 */
async function copyPlanDayInternal(input: CopyPlanDayInput): Promise<void> {
  const sourceItems = await dbQuery<MealPlanItemRow>(
    `SELECT * FROM meal_plan_items
     WHERE plan_id = ? AND date = ?
     ORDER BY meal_id, sort_order, id`,
    [input.sourcePlanId, input.sourceDate],
  );
  if (sourceItems.length === 0) {
    throw new Error("За този ден няма елементи за копиране.");
  }
  const targetWeekStart = startOfIsoWeek(input.targetDate);
  const statements: BatchStatement[] = [ensurePlanStatement(targetWeekStart)];
  for (const item of sourceItems) {
    statements.push({
      sql: `INSERT INTO meal_plan_items
              (plan_id, date, meal_id, recipe_id, saved_meal_id, label, servings, sort_order)
            SELECT p.id, ?, ?, ?, ?, ?, ?, ?
            FROM meal_plans p
            WHERE p.start_date = ?`,
      params: [
        input.targetDate,
        item.meal_id,
        item.recipe_id,
        item.saved_meal_id,
        item.label,
        item.servings,
        item.sort_order,
        targetWeekStart,
      ],
    });
  }
  await dbBatch(statements);
  const [targetPlan] = await dbQuery<{ id: number }>(
    "SELECT id FROM meal_plans WHERE start_date = ?",
    [targetWeekStart],
  );
  if (targetPlan) {
    await syncGroceryForPlanInternal(targetPlan.id);
  }
}

function groceryActionStatement(action: GrocerySyncAction, planId: number): BatchStatement {
  switch (action.type) {
    case "insert":
      return {
        sql: "INSERT INTO grocery_items (plan_id, name, quantity, unit, checked) VALUES (?, ?, ?, ?, 0)",
        params: [planId, action.name, action.quantity, action.unit],
      };
    case "update":
      return {
        sql: `UPDATE grocery_items
              SET name = ?, quantity = ?, unit = ?, checked = ?, updated_at = ${NOW_SQL}
              WHERE id = ?`,
        params: [action.name, action.quantity, action.unit, action.checked, action.id],
      };
    case "delete":
      return {
        sql: "DELETE FROM grocery_items WHERE id = ?",
        params: [action.id],
      };
  }
}

/**
 * Преизгражда списъка за пазаруване на плана от съставките на планираните рецепти.
 * Пази отметките по съвпадение name+unit, премахва остарелите автоматични редове
 * и не пипа ръчно добавените артикули (ключовете им се пазят в settings).
 * Връща true, ако е имало промени по базата.
 */
async function syncGroceryForPlanInternal(planId: number): Promise<boolean> {
  const [plan] = await dbQuery<{ id: number }>("SELECT id FROM meal_plans WHERE id = ?", [planId]);
  if (!plan) {
    return false;
  }

  const planItems = await dbQuery<Pick<MealPlanItemRow, "recipe_id" | "servings">>(
    "SELECT recipe_id, servings FROM meal_plan_items WHERE plan_id = ?",
    [planId],
  );

  let aggregated: GroceryAggregate[] = [];
  if (planItems.some((item) => item.recipe_id != null)) {
    const recipes = await dbQuery<RecipeRow>("SELECT * FROM recipes");
    const ingredients = await dbQuery<Pick<RecipeIngredientRow, "recipe_id" | "label" | "grams">>(
      "SELECT recipe_id, label, grams FROM recipe_ingredients ORDER BY recipe_id, sort_order, id",
    );
    const ingredientsByRecipe = new Map<number, GroceryIngredient[]>();
    for (const ingredient of ingredients) {
      const list = ingredientsByRecipe.get(ingredient.recipe_id) ?? [];
      list.push({ name: ingredient.label, grams: ingredient.grams, unit: "г" });
      ingredientsByRecipe.set(ingredient.recipe_id, list);
    }
    const groceryRecipes: GroceryRecipe[] = recipes.map((recipe) => ({
      id: recipe.id,
      servings_count: recipe.servings_count,
      ingredients: ingredientsByRecipe.get(recipe.id) ?? [],
    }));
    aggregated = aggregateGroceryItems(planItems, groceryRecipes);
  }

  const settingKey = manualGrocerySettingKey(planId);
  const [setting] = await dbQuery<{ value: string }>("SELECT value FROM settings WHERE key = ?", [
    settingKey,
  ]);
  const manualKeys = parseManualGroceryKeys(setting?.value);
  const existing = await dbQuery<GroceryItemRow>(
    "SELECT * FROM grocery_items WHERE plan_id = ? ORDER BY id",
    [planId],
  );
  const actions = planGrocerySync(aggregated, existing, manualKeys);
  if (actions.length === 0) {
    return false;
  }
  await dbBatch(actions.map((action) => groceryActionStatement(action, planId)));
  return true;
}

export type ManualGroceryInput = {
  name: string;
  quantity: number | null;
  unit: string | null;
};

/** Добавя ръчен артикул (име, количество по избор, мярка по избор) към списъка на плана. */
async function addManualGroceryItemInternal(
  planId: number,
  input: ManualGroceryInput,
): Promise<void> {
  const name = input.name.trim();
  if (name === "") {
    throw new Error("Въведи име на артикул.");
  }
  if (input.quantity != null && (!Number.isFinite(input.quantity) || input.quantity <= 0)) {
    throw new Error("Количеството трябва да е положително число или празно.");
  }
  const unit = input.unit?.trim() ? input.unit.trim() : null;
  const quantity = input.quantity == null ? null : round(input.quantity, 2);
  const key = groceryKey(name, unit);
  const settingKey = manualGrocerySettingKey(planId);

  const [setting] = await dbQuery<{ value: string }>("SELECT value FROM settings WHERE key = ?", [
    settingKey,
  ]);
  const existing = await dbQuery<GroceryItemRow>(
    "SELECT * FROM grocery_items WHERE plan_id = ? ORDER BY id",
    [planId],
  );
  const match = existing.find((row) => groceryKey(row.name, row.unit) === key);

  const statements: BatchStatement[] = [];
  if (match) {
    let mergedQuantity: number | null;
    if (quantity == null) {
      mergedQuantity = match.quantity;
    } else if (match.quantity == null) {
      mergedQuantity = quantity;
    } else {
      mergedQuantity = round(match.quantity + quantity, 2);
    }
    statements.push({
      sql: `UPDATE grocery_items SET quantity = ?, updated_at = ${NOW_SQL} WHERE id = ?`,
      params: [mergedQuantity, match.id],
    });
  } else {
    statements.push({
      sql: "INSERT INTO grocery_items (plan_id, name, quantity, unit, checked) VALUES (?, ?, ?, ?, 0)",
      params: [planId, name, quantity, unit],
    });
  }

  const keys = new Set(parseManualGroceryKeys(setting?.value));
  keys.add(key);
  statements.push({
    sql: `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ${NOW_SQL})
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    params: [settingKey, serializeManualGroceryKeys(keys)],
  });
  await dbBatch(statements);
}

async function removeGroceryItemInternal(
  item: Pick<GroceryItemRow, "id" | "plan_id" | "name" | "unit">,
): Promise<void> {
  const key = groceryKey(item.name, item.unit);
  const settingKey = manualGrocerySettingKey(item.plan_id);
  const [setting] = await dbQuery<{ value: string }>("SELECT value FROM settings WHERE key = ?", [
    settingKey,
  ]);
  const statements: BatchStatement[] = [
    { sql: "DELETE FROM grocery_items WHERE id = ?", params: [item.id] },
  ];
  if (setting) {
    const existingKeys = parseManualGroceryKeys(setting.value);
    const nextKeys = existingKeys.filter((existingKey) => existingKey !== key);
    if (nextKeys.length !== existingKeys.length) {
      statements.push({
        sql: `UPDATE settings SET value = ?, updated_at = ${NOW_SQL} WHERE key = ?`,
        params: [serializeManualGroceryKeys(nextKeys), settingKey],
      });
    }
  }
  await dbBatch(statements);
}

async function setGroceryItemCheckedInternal(id: number, checked: boolean): Promise<void> {
  await dbExecute(`UPDATE grocery_items SET checked = ?, updated_at = ${NOW_SQL} WHERE id = ?`, [
    checked ? 1 : 0,
    id,
  ]);
}

async function clearGroceryChecksInternal(planId: number): Promise<void> {
  await dbExecute(
    `UPDATE grocery_items SET checked = 0, updated_at = ${NOW_SQL} WHERE plan_id = ? AND checked = 1`,
    [planId],
  );
}

// ---------------------------------------------------------------------------
// Публични операции — всички минават през сериализираната опашка за записи.
// ---------------------------------------------------------------------------

export function ensurePlanForWeek(weekStart: string): Promise<number> {
  return enqueueWrite(() => ensurePlanForWeekInternal(weekStart));
}

export function addPlanItem(input: NewPlanItemInput): Promise<void> {
  return enqueueWrite(() => addPlanItemInternal(input));
}

export function updatePlanItem(input: UpdatePlanItemInput): Promise<void> {
  return enqueueWrite(() => updatePlanItemInternal(input));
}

export function removePlanItem(item: Pick<MealPlanItemRow, "id" | "plan_id">): Promise<void> {
  return enqueueWrite(() => removePlanItemInternal(item));
}

export function swapPlanItems(a: SwapEndpoints, b: SwapEndpoints): Promise<void> {
  return enqueueWrite(() => swapPlanItemsInternal(a, b));
}

export function copyPlanDay(input: CopyPlanDayInput): Promise<void> {
  return enqueueWrite(() => copyPlanDayInternal(input));
}

export function syncGroceryForPlan(planId: number): Promise<boolean> {
  return enqueueWrite(() => syncGroceryForPlanInternal(planId));
}

export function addManualGroceryItem(planId: number, input: ManualGroceryInput): Promise<void> {
  return enqueueWrite(() => addManualGroceryItemInternal(planId, input));
}

export function removeGroceryItem(
  item: Pick<GroceryItemRow, "id" | "plan_id" | "name" | "unit">,
): Promise<void> {
  return enqueueWrite(() => removeGroceryItemInternal(item));
}

export function setGroceryItemChecked(id: number, checked: boolean): Promise<void> {
  return enqueueWrite(() => setGroceryItemCheckedInternal(id, checked));
}

export function clearGroceryChecks(planId: number): Promise<void> {
  return enqueueWrite(() => clearGroceryChecksInternal(planId));
}
