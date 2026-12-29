export type FoodSource = "usda" | "off" | "user";
export type Sex = "female" | "male";
export type GoalType = "lose" | "maintain" | "gain";
export type MeasurementType = "waist" | "hips" | "chest" | "neck" | "arm" | "thigh" | "calf";

export type ProfileRow = {
  id: number;
  display_name: string | null;
  age_years: number | null;
  sex: Sex | null;
  height_cm: number | null;
  activity_level: "sedentary" | "light" | "moderate" | "active" | "very_active" | null;
  goal_type: GoalType | null;
  target_weight_kg: number | null;
  weekly_rate_kg: number | null;
  water_goal_ml: number | null;
  onboarding_complete: number;
  created_at: string;
  updated_at: string;
};

export type GoalsRow = {
  id: number;
  effective_from: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  created_at: string;
};

export type FoodRow = {
  id: number;
  source: FoodSource;
  source_id: string | null;
  barcode: string | null;
  brand: string | null;
  name: string;
  name_original: string | null;
  aliases: string | null;
  category: string | null;
  kcal_100g: number;
  protein_100g: number | null;
  carbs_100g: number | null;
  fat_100g: number | null;
  fiber_100g: number | null;
  sugars_100g: number | null;
  sodium_100g: number | null;
  salt_100g: number | null;
  source_license: string | null;
  source_updated_at: string | null;
  is_verified: number;
  created_at: string;
  updated_at: string;
};

export type FoodServingRow = {
  id: number;
  food_id: number;
  label: string;
  grams: number;
  is_default: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type MealSlotRow = {
  id: number;
  key: string;
  name: string;
  sort_order: number;
  created_at: string;
};

export type RecipeRow = {
  id: number;
  name: string;
  description: string | null;
  servings_count: number;
  created_at: string;
  updated_at: string;
};

export type RecipeIngredientRow = {
  id: number;
  recipe_id: number;
  food_id: number | null;
  label: string;
  grams: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type SavedMealRow = {
  id: number;
  name: string;
  created_at: string;
  updated_at: string;
};

export type SavedMealItemRow = {
  id: number;
  saved_meal_id: number;
  item_type: "food" | "recipe";
  food_id: number | null;
  recipe_id: number | null;
  label: string;
  servings: number;
  grams: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type DiaryEntryRow = {
  id: number;
  date: string;
  meal_id: number;
  source_type: "food" | "recipe" | "saved_meal" | "quick_add";
  source_id: number | null;
  label: string;
  details: string | null;
  servings: number;
  grams: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sugars_g: number | null;
  sodium_mg: number | null;
  logged_at: string;
  created_at: string;
  updated_at: string;
};

export const SUPPLEMENT_KEYS = ["creatine", "magnesium", "vitamin_d3", "omega_3"] as const;
export type SupplementKey = (typeof SUPPLEMENT_KEYS)[number];

export type SupplementLogRow = {
  date: string;
  supplement_key: SupplementKey;
  created_at: string;
  updated_at: string;
};

export type WeightRow = {
  date: string;
  weight_kg: number;
  note: string | null;
  created_at: string;
  updated_at: string;
};

export type MeasurementRow = {
  id: number;
  date: string;
  type: MeasurementType;
  value_cm: number;
  created_at: string;
  updated_at: string;
};

export type WaterLogRow = {
  date: string;
  amount_ml: number;
  updated_at: string;
};

export type MealPlanRow = {
  id: number;
  name: string;
  start_date: string;
  created_at: string;
  updated_at: string;
};

export type MealPlanItemRow = {
  id: number;
  plan_id: number;
  date: string;
  meal_id: number;
  recipe_id: number | null;
  saved_meal_id: number | null;
  label: string;
  servings: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type GroceryItemRow = {
  id: number;
  plan_id: number;
  name: string;
  quantity: number | null;
  unit: string | null;
  checked: number;
  created_at: string;
  updated_at: string;
};

export const MEASUREMENT_LABELS: Record<MeasurementType, string> = {
  waist: "Талия",
  hips: "Ханш",
  chest: "Гърди",
  neck: "Шия",
  arm: "Ръка",
  thigh: "Бедро",
  calf: "Прасец",
};

export const SOURCE_LABELS = {
  usda: "USDA FoodData Central",
  off: "Open Food Facts",
  user: "Собствена храна",
} as const;

export const SUPPLEMENT_LABELS: Record<SupplementKey, string> = {
  creatine: "Креатин",
  magnesium: "Магнезий",
  vitamin_d3: "Витамин D3",
  omega_3: "Омега 3",
};
