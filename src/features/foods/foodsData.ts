import { useQuery } from "@tanstack/react-query";
import { useDbData } from "../../db/hooks";
import type {
  FoodRow,
  FoodServingRow,
  MealSlotRow,
  RecipeIngredientRow,
  RecipeRow,
  SavedMealItemRow,
  SavedMealRow,
} from "../../db/models";
import { queryFoodsByIds, queryServingsByFoodIds } from "./foodsDb";

function uniqueSortedIds(ids: number[]): number[] {
  return [...new Set(ids.filter((id) => Number.isFinite(id)))].sort((left, right) => left - right);
}

export function useFoodsByIds(ids: number[], enabled = true) {
  const uniqueIds = uniqueSortedIds(ids);
  return useQuery<FoodRow[]>({
    queryKey: ["foods", "by-ids", uniqueIds.join(",")],
    queryFn: () => queryFoodsByIds(uniqueIds),
    enabled: enabled && uniqueIds.length > 0,
  });
}

export function useServingsByFoodIds(ids: number[], enabled = true) {
  const uniqueIds = uniqueSortedIds(ids);
  return useQuery<FoodServingRow[]>({
    queryKey: ["foods", "servings-by-food-ids", uniqueIds.join(",")],
    queryFn: () => queryServingsByFoodIds(uniqueIds),
    enabled: enabled && uniqueIds.length > 0,
  });
}

export function useMealSlots() {
  return useDbData<MealSlotRow>(
    ["foods", "meal-slots"],
    "SELECT * FROM meal_slots ORDER BY sort_order, id",
  );
}

export function useOwnFoodsData() {
  const foodsQuery = useDbData<FoodRow>(
    ["foods", "own-foods"],
    "SELECT * FROM foods WHERE source = 'user' ORDER BY name COLLATE NOCASE, id",
  );
  const servingsQuery = useDbData<FoodServingRow>(
    ["foods", "own-servings"],
    `SELECT fs.* FROM food_servings fs
     JOIN foods f ON f.id = fs.food_id
     WHERE f.source = 'user'
     ORDER BY fs.food_id, fs.is_default DESC, fs.sort_order, fs.id`,
  );
  return {
    foods: foodsQuery.data ?? [],
    servings: servingsQuery.data ?? [],
    isLoading: foodsQuery.isLoading || servingsQuery.isLoading,
    error: foodsQuery.error ?? servingsQuery.error ?? null,
    refetch: () => {
      void foodsQuery.refetch();
      void servingsQuery.refetch();
    },
  };
}

export function useRecipesData() {
  const recipesQuery = useDbData<RecipeRow>(
    ["foods", "recipes"],
    "SELECT * FROM recipes ORDER BY name COLLATE NOCASE, id",
  );
  const ingredientsQuery = useDbData<RecipeIngredientRow>(
    ["foods", "recipe-ingredients"],
    "SELECT * FROM recipe_ingredients ORDER BY recipe_id, sort_order, id",
  );
  return {
    recipes: recipesQuery.data ?? [],
    ingredients: ingredientsQuery.data ?? [],
    isLoading: recipesQuery.isLoading || ingredientsQuery.isLoading,
    error: recipesQuery.error ?? ingredientsQuery.error ?? null,
    refetch: () => {
      void recipesQuery.refetch();
      void ingredientsQuery.refetch();
    },
  };
}

export function useSavedMealsData() {
  const mealsQuery = useDbData<SavedMealRow>(
    ["foods", "saved-meals"],
    "SELECT * FROM saved_meals ORDER BY name COLLATE NOCASE, id",
  );
  const itemsQuery = useDbData<SavedMealItemRow>(
    ["foods", "saved-meal-items"],
    "SELECT * FROM saved_meal_items ORDER BY saved_meal_id, sort_order, id",
  );
  return {
    meals: mealsQuery.data ?? [],
    items: itemsQuery.data ?? [],
    isLoading: mealsQuery.isLoading || itemsQuery.isLoading,
    error: mealsQuery.error ?? itemsQuery.error ?? null,
    refetch: () => {
      void mealsQuery.refetch();
      void itemsQuery.refetch();
    },
  };
}
