import { dbBatch, dbExecute, dbQuery } from "../../db/client";
import type { FoodRow, FoodServingRow } from "../../db/models";
import type { BatchStatement, DbParam } from "../../db/types";
import {
  type DiaryEntryInsert,
  OWN_FOOD_LICENSE,
  type OwnFoodValues,
  type RecipeValues,
  type SavedMealValues,
} from "./foodsLogic";

const INSERT_DIARY_SQL = `
  INSERT INTO diary_entries (
    date, meal_id, source_type, source_id, label, details, servings, grams,
    kcal, protein_g, carbs_g, fat_g, fiber_g, sugars_g, sodium_mg
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

export async function insertDiaryEntry(entry: DiaryEntryInsert): Promise<void> {
  await dbExecute(INSERT_DIARY_SQL, [
    entry.date,
    entry.mealId,
    entry.sourceType,
    entry.sourceId,
    entry.label,
    entry.details,
    entry.servings,
    entry.grams,
    entry.kcal,
    entry.protein_g,
    entry.carbs_g,
    entry.fat_g,
    entry.fiber_g,
    entry.sugars_g,
    entry.sodium_mg,
  ]);
}

function newSourceToken(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// --- Собствени храни -------------------------------------------------------

const INSERT_OWN_FOOD_SQL = `
  INSERT INTO foods (
    source, source_id, barcode, brand, name, name_original, aliases, category,
    kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sugars_100g,
    sodium_100g, salt_100g, source_license, source_updated_at, is_verified
  ) VALUES ('user', ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
`;

const UPDATE_OWN_FOOD_SQL = `
  UPDATE foods SET
    barcode = ?, brand = ?, name = ?, aliases = ?, category = ?,
    kcal_100g = ?, protein_100g = ?, carbs_100g = ?, fat_100g = ?,
    fiber_100g = ?, sugars_100g = ?, sodium_100g = ?, salt_100g = ?,
    source_license = ?, source_updated_at = ?,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = ? AND source = 'user'
`;

const INSERT_SERVING_FOR_NEW_FOOD_SQL = `
  INSERT INTO food_servings (food_id, label, grams, is_default, sort_order)
  VALUES ((SELECT id FROM foods WHERE source = 'user' AND source_id = ?), ?, ?, ?, ?)
`;

const INSERT_SERVING_FOR_FOOD_SQL = `
  INSERT INTO food_servings (food_id, label, grams, is_default, sort_order)
  VALUES (?, ?, ?, ?, ?)
`;

export async function saveOwnFood(input: {
  foodId: number | null;
  values: OwnFoodValues;
}): Promise<void> {
  const { values } = input;
  const sourceUpdatedAt = new Date().toISOString();

  if (input.foodId == null) {
    const sourceId = `user-${newSourceToken()}`;
    const statements: BatchStatement[] = [
      {
        sql: INSERT_OWN_FOOD_SQL,
        params: [
          sourceId,
          values.barcode,
          values.brand,
          values.name,
          values.aliases,
          values.category,
          values.kcal_100g,
          values.protein_100g,
          values.carbs_100g,
          values.fat_100g,
          values.fiber_100g,
          values.sugars_100g,
          values.sodium_100g,
          values.salt_100g,
          OWN_FOOD_LICENSE,
          sourceUpdatedAt,
        ],
      },
      ...values.servings.map<BatchStatement>((serving, index) => ({
        sql: INSERT_SERVING_FOR_NEW_FOOD_SQL,
        params: [sourceId, serving.label, serving.grams, serving.isDefault ? 1 : 0, index + 1],
      })),
    ];
    await dbBatch(statements);
    return;
  }

  const statements: BatchStatement[] = [
    {
      sql: UPDATE_OWN_FOOD_SQL,
      params: [
        values.barcode,
        values.brand,
        values.name,
        values.aliases,
        values.category,
        values.kcal_100g,
        values.protein_100g,
        values.carbs_100g,
        values.fat_100g,
        values.fiber_100g,
        values.sugars_100g,
        values.sodium_100g,
        values.salt_100g,
        OWN_FOOD_LICENSE,
        sourceUpdatedAt,
        input.foodId,
      ],
    },
    { sql: "DELETE FROM food_servings WHERE food_id = ?", params: [input.foodId] },
    ...values.servings.map<BatchStatement>((serving, index) => ({
      sql: INSERT_SERVING_FOR_FOOD_SQL,
      params: [input.foodId, serving.label, serving.grams, serving.isDefault ? 1 : 0, index + 1],
    })),
  ];
  const results = await dbBatch(statements);
  if ((results[0]?.changes ?? 0) === 0) {
    throw new Error("Храната не е намерена или не е собствена храна.");
  }
}

export async function deleteOwnFood(foodId: number): Promise<void> {
  await dbExecute("DELETE FROM foods WHERE id = ? AND source = 'user'", [foodId]);
}

// --- Рецепти ----------------------------------------------------------------

const INSERT_RECIPE_SQL =
  "INSERT INTO recipes (name, description, servings_count) VALUES (?, ?, ?)";

const UPDATE_RECIPE_SQL = `
  UPDATE recipes SET
    name = ?, description = ?, servings_count = ?,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = ?
`;

const INSERT_INGREDIENT_FOR_NEW_RECIPE_SQL = `
  INSERT INTO recipe_ingredients (
    recipe_id, food_id, label, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, sort_order
  ) VALUES ((SELECT MAX(id) FROM recipes), ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

const INSERT_INGREDIENT_FOR_RECIPE_SQL = `
  INSERT INTO recipe_ingredients (
    recipe_id, food_id, label, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, sort_order
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

function ingredientStatement(
  ingredient: RecipeValues["ingredients"][number],
  index: number,
  recipeId: number | null,
): BatchStatement {
  const params: DbParam[] = [
    ingredient.foodId,
    ingredient.label,
    ingredient.grams,
    ingredient.kcal,
    ingredient.protein_g,
    ingredient.carbs_g,
    ingredient.fat_g,
    ingredient.fiber_g,
    index + 1,
  ];
  if (recipeId == null) {
    return { sql: INSERT_INGREDIENT_FOR_NEW_RECIPE_SQL, params };
  }
  return { sql: INSERT_INGREDIENT_FOR_RECIPE_SQL, params: [recipeId, ...params] };
}

export async function saveRecipe(input: {
  recipeId: number | null;
  values: RecipeValues;
}): Promise<void> {
  const { values } = input;

  if (input.recipeId == null) {
    const statements: BatchStatement[] = [
      {
        sql: INSERT_RECIPE_SQL,
        params: [values.name, values.description, values.servingsCount],
      },
      ...values.ingredients.map((ingredient, index) =>
        ingredientStatement(ingredient, index, null),
      ),
    ];
    await dbBatch(statements);
    return;
  }

  const statements: BatchStatement[] = [
    {
      sql: UPDATE_RECIPE_SQL,
      params: [values.name, values.description, values.servingsCount, input.recipeId],
    },
    { sql: "DELETE FROM recipe_ingredients WHERE recipe_id = ?", params: [input.recipeId] },
    ...values.ingredients.map((ingredient, index) =>
      ingredientStatement(ingredient, index, input.recipeId),
    ),
  ];
  const results = await dbBatch(statements);
  if ((results[0]?.changes ?? 0) === 0) {
    throw new Error("Рецептата не е намерена.");
  }
}

export async function deleteRecipe(recipeId: number): Promise<void> {
  await dbExecute("DELETE FROM recipes WHERE id = ?", [recipeId]);
}

// --- Запазени ястия ---------------------------------------------------------

const INSERT_SAVED_MEAL_SQL = "INSERT INTO saved_meals (name) VALUES (?)";

const UPDATE_SAVED_MEAL_SQL = `
  UPDATE saved_meals SET
    name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE id = ?
`;

const INSERT_SAVED_MEAL_ITEM_FOR_NEW_MEAL_SQL = `
  INSERT INTO saved_meal_items (
    saved_meal_id, item_type, food_id, recipe_id, label, servings, grams,
    kcal, protein_g, carbs_g, fat_g, fiber_g, sort_order
  ) VALUES ((SELECT MAX(id) FROM saved_meals), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

const INSERT_SAVED_MEAL_ITEM_SQL = `
  INSERT INTO saved_meal_items (
    saved_meal_id, item_type, food_id, recipe_id, label, servings, grams,
    kcal, protein_g, carbs_g, fat_g, fiber_g, sort_order
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

function savedMealItemStatement(
  item: SavedMealValues["items"][number],
  index: number,
  savedMealId: number | null,
): BatchStatement {
  const params: DbParam[] = [
    item.itemType,
    item.foodId,
    item.recipeId,
    item.label,
    item.servings,
    item.grams,
    item.kcal,
    item.protein_g,
    item.carbs_g,
    item.fat_g,
    item.fiber_g,
    index + 1,
  ];
  if (savedMealId == null) {
    return { sql: INSERT_SAVED_MEAL_ITEM_FOR_NEW_MEAL_SQL, params };
  }
  return { sql: INSERT_SAVED_MEAL_ITEM_SQL, params: [savedMealId, ...params] };
}

export async function saveSavedMeal(input: {
  savedMealId: number | null;
  values: SavedMealValues;
}): Promise<void> {
  const { values } = input;

  if (input.savedMealId == null) {
    const statements: BatchStatement[] = [
      { sql: INSERT_SAVED_MEAL_SQL, params: [values.name] },
      ...values.items.map((item, index) => savedMealItemStatement(item, index, null)),
    ];
    await dbBatch(statements);
    return;
  }

  const statements: BatchStatement[] = [
    { sql: UPDATE_SAVED_MEAL_SQL, params: [values.name, input.savedMealId] },
    { sql: "DELETE FROM saved_meal_items WHERE saved_meal_id = ?", params: [input.savedMealId] },
    ...values.items.map((item, index) => savedMealItemStatement(item, index, input.savedMealId)),
  ];
  const results = await dbBatch(statements);
  if ((results[0]?.changes ?? 0) === 0) {
    throw new Error("Ястието не е намерено.");
  }
}

export async function deleteSavedMeal(savedMealId: number): Promise<void> {
  await dbExecute("DELETE FROM saved_meals WHERE id = ?", [savedMealId]);
}

// --- Заявки за форми --------------------------------------------------------

function placeholders(count: number): string {
  return Array.from({ length: count }, () => "?").join(", ");
}

export async function queryFoodsByIds(ids: number[]): Promise<FoodRow[]> {
  if (ids.length === 0) {
    return [];
  }
  return dbQuery<FoodRow>(`SELECT * FROM foods WHERE id IN (${placeholders(ids.length)})`, ids);
}

export async function queryServingsByFoodIds(ids: number[]): Promise<FoodServingRow[]> {
  if (ids.length === 0) {
    return [];
  }
  return dbQuery<FoodServingRow>(
    `SELECT * FROM food_servings WHERE food_id IN (${placeholders(ids.length)})
     ORDER BY food_id, is_default DESC, sort_order, id`,
    ids,
  );
}
