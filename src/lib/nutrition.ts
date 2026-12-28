import type { Sex } from "../db/models";

export const ACTIVITY_LEVELS = [
  { value: "sedentary", label: "Заседнал", multiplier: 1.2 },
  { value: "light", label: "Лека активност", multiplier: 1.375 },
  { value: "moderate", label: "Умерена активност", multiplier: 1.55 },
  { value: "active", label: "Висока активност", multiplier: 1.725 },
  { value: "very_active", label: "Много висока активност", multiplier: 1.9 },
] as const;

export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number]["value"];

export const ACTIVITY_LABEL: Record<ActivityLevel, string> = {
  sedentary: "Заседнал",
  light: "Лека активност",
  moderate: "Умерена активност",
  active: "Висока активност",
  very_active: "Много висока активност",
};

export const GOAL_LABEL = {
  lose: "Отслабване",
  maintain: "Поддържане",
  gain: "Качване",
} as const;

export const SEX_LABEL: Record<Sex, string> = {
  female: "Жена",
  male: "Мъж",
};

export type MacroPercentages = { protein: number; carbs: number; fat: number };

export const DEFAULT_MACRO_PERCENTAGES: MacroPercentages = {
  protein: 25,
  carbs: 45,
  fat: 30,
};

export type HasMacros = {
  protein_g?: number | null;
  carbs_g?: number | null;
  fat_g?: number | null;
};

export type MacroValues = {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
  sugars_g: number | null;
  sodium_mg: number | null;
};

export type Per100Values = {
  kcal_100g: number;
  protein_100g: number | null;
  carbs_100g: number | null;
  fat_100g: number | null;
  fiber_100g: number | null;
  sugars_100g: number | null;
  sodium_100g: number | null;
};

export function round(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

export function calculateBmr(input: {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
}): number {
  const base = 10 * input.weightKg + 6.25 * input.heightCm - 5 * input.age;
  return base + (input.sex === "male" ? 5 : -161);
}

export function activityMultiplier(level: ActivityLevel): number {
  return ACTIVITY_LEVELS.find((item) => item.value === level)?.multiplier ?? 1.2;
}

export function calculateTdee(bmr: number, level: ActivityLevel): number {
  return bmr * activityMultiplier(level);
}

export function calculateCalorieTarget(input: {
  bmr: number;
  activityLevel: ActivityLevel;
  goalType: "lose" | "maintain" | "gain";
  weeklyRateKg: number;
}): number {
  const maintenance = calculateTdee(input.bmr, input.activityLevel);
  const dailyAdjustment = (input.weeklyRateKg * 7700) / 7;
  const raw =
    input.goalType === "lose"
      ? maintenance - dailyAdjustment
      : input.goalType === "gain"
        ? maintenance + dailyAdjustment
        : maintenance;
  return Math.max(800, roundTo(raw, 10));
}

export function lowCalorieWarning(calories: number, sex: Sex): string | null {
  const threshold = sex === "female" ? 1200 : 1500;
  if (calories < threshold) {
    return `Целта е под ${threshold} kcal. Това може да е твърде ниско за поддържане на енергията и хранителните нужди. Приложението не дава медицински съвет — обсъди целта с лекар или диетолог.`;
  }
  return null;
}

export function macroGramsFromPercent(calories: number, percentages: MacroPercentages) {
  return {
    protein_g: round((calories * percentages.protein) / 100 / 4, 1),
    carbs_g: round((calories * percentages.carbs) / 100 / 4, 1),
    fat_g: round((calories * percentages.fat) / 100 / 9, 1),
  };
}

export function macroPercentagesFromGrams(grams: {
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}): MacroPercentages {
  const proteinKcal = grams.protein_g * 4;
  const carbsKcal = grams.carbs_g * 4;
  const fatKcal = grams.fat_g * 9;
  const total = proteinKcal + carbsKcal + fatKcal;
  if (total <= 0) {
    return { protein: 0, carbs: 0, fat: 0 };
  }
  return {
    protein: round((proteinKcal / total) * 100, 0),
    carbs: round((carbsKcal / total) * 100, 0),
    fat: round((fatKcal / total) * 100, 0),
  };
}

export function isMacroMismatch(kcal: number, macros: HasMacros): boolean {
  const protein = macros.protein_g;
  const carbs = macros.carbs_g;
  const fat = macros.fat_g;
  if (protein == null && carbs == null && fat == null) {
    return false;
  }
  const calculated = (protein ?? 0) * 4 + (carbs ?? 0) * 4 + (fat ?? 0) * 9;
  const tolerance = Math.max(120, kcal * 0.25);
  return Math.abs(calculated - kcal) > tolerance;
}

export function kjToKcal(kj: number): number {
  return round(kj / 4.184, 1);
}

export function saltToSodiumMg(saltG: number): number {
  return round((saltG * 1000) / 2.5, 1);
}

export function perServingToPer100g(
  values: { kcal: number; protein?: number | null; carbs?: number | null; fat?: number | null },
  servingGrams: number,
) {
  if (servingGrams <= 0) {
    throw new Error("Грамажът на порцията трябва да е положителен.");
  }
  const scale = (value: number | null | undefined, fallback: number | null) =>
    value == null ? fallback : round((value * 100) / servingGrams, 1);
  return {
    kcal_100g: round((values.kcal * 100) / servingGrams, 1),
    protein_100g: scale(values.protein, 0),
    carbs_100g: scale(values.carbs, 0),
    fat_100g: scale(values.fat, 0),
  };
}

export function nutrientsForGrams(food: Per100Values, grams: number): MacroValues {
  const scale = grams / 100;
  const scaleNullable = (value: number | null) => (value == null ? null : round(value * scale, 1));
  return {
    kcal: round(food.kcal_100g * scale, 1),
    protein_g: round((food.protein_100g ?? 0) * scale, 1),
    carbs_g: round((food.carbs_100g ?? 0) * scale, 1),
    fat_g: round((food.fat_100g ?? 0) * scale, 1),
    fiber_g: scaleNullable(food.fiber_100g),
    sugars_g: scaleNullable(food.sugars_100g),
    sodium_mg: scaleNullable(food.sodium_100g),
  };
}

export function scaleNutrients(values: MacroValues, factor: number): MacroValues {
  const scaleNullable = (value: number | null) => (value == null ? null : round(value * factor, 1));
  return {
    kcal: round(values.kcal * factor, 1),
    protein_g: round(values.protein_g * factor, 1),
    carbs_g: round(values.carbs_g * factor, 1),
    fat_g: round(values.fat_g * factor, 1),
    fiber_g: scaleNullable(values.fiber_g),
    sugars_g: scaleNullable(values.sugars_g),
    sodium_mg: scaleNullable(values.sodium_mg),
  };
}

export function sumNutrients(items: MacroValues[]): MacroValues {
  return items.reduce<MacroValues>(
    (total, item) => ({
      kcal: round(total.kcal + item.kcal, 1),
      protein_g: round(total.protein_g + item.protein_g, 1),
      carbs_g: round(total.carbs_g + item.carbs_g, 1),
      fat_g: round(total.fat_g + item.fat_g, 1),
      fiber_g:
        total.fiber_g == null && item.fiber_g == null
          ? null
          : round((total.fiber_g ?? 0) + (item.fiber_g ?? 0), 1),
      sugars_g:
        total.sugars_g == null && item.sugars_g == null
          ? null
          : round((total.sugars_g ?? 0) + (item.sugars_g ?? 0), 1),
      sodium_mg:
        total.sodium_mg == null && item.sodium_mg == null
          ? null
          : round((total.sodium_mg ?? 0) + (item.sodium_mg ?? 0), 1),
    }),
    {
      kcal: 0,
      protein_g: 0,
      carbs_g: 0,
      fat_g: 0,
      fiber_g: null,
      sugars_g: null,
      sodium_mg: null,
    },
  );
}

export type RecipeIngredientInput = {
  label: string;
  grams: number;
  kcal_100g: number;
  protein_100g: number | null;
  carbs_100g: number | null;
  fat_100g: number | null;
  fiber_100g: number | null;
};

export function calculateRecipe(ingredients: RecipeIngredientInput[], servingsCount: number) {
  if (servingsCount <= 0) {
    throw new Error("Броят порции трябва да е положителен.");
  }
  const ingredientsWithMacros = ingredients.map((ingredient) => {
    const nutrients = nutrientsForGrams(
      {
        kcal_100g: ingredient.kcal_100g,
        protein_100g: ingredient.protein_100g,
        carbs_100g: ingredient.carbs_100g,
        fat_100g: ingredient.fat_100g,
        fiber_100g: ingredient.fiber_100g,
        sugars_100g: null,
        sodium_100g: null,
      },
      ingredient.grams,
    );
    return { ...ingredient, nutrients };
  });
  const total = sumNutrients(ingredientsWithMacros.map((ingredient) => ingredient.nutrients));
  const perServing = scaleNutrients(total, 1 / servingsCount);
  return { ingredients: ingredientsWithMacros, total, perServing };
}

export function formatNutrient(value: number | null | undefined, decimals = 0): string {
  if (value == null || Number.isNaN(value)) {
    return "—";
  }
  return value.toLocaleString("bg-BG", {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

export function isIncompleteFood(values: {
  protein_100g: number | null;
  carbs_100g: number | null;
  fat_100g: number | null;
}): boolean {
  return values.protein_100g == null || values.carbs_100g == null || values.fat_100g == null;
}

export function estimateDailyCalories(
  profile: {
    sex: Sex;
    age_years: number;
    height_cm: number;
    activity_level: ActivityLevel;
    goal_type: "lose" | "maintain" | "gain";
    weekly_rate_kg: number;
  },
  weightKg: number,
): { bmr: number; tdee: number; target: number } {
  const bmr = calculateBmr({
    sex: profile.sex,
    age: profile.age_years,
    heightCm: profile.height_cm,
    weightKg,
  });
  return {
    bmr: round(bmr),
    tdee: round(calculateTdee(bmr, profile.activity_level)),
    target: calculateCalorieTarget({
      bmr,
      activityLevel: profile.activity_level,
      goalType: profile.goal_type,
      weeklyRateKg: profile.weekly_rate_kg,
    }),
  };
}
