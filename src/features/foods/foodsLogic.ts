import type {
  FoodRow,
  FoodServingRow,
  FoodSource,
  MealSlotRow,
  RecipeIngredientRow,
  RecipeRow,
  SavedMealItemRow,
  SavedMealRow,
} from "../../db/models";
import {
  calculateRecipe,
  formatNutrient,
  isMacroMismatch,
  kjToKcal,
  type MacroValues,
  nutrientsForGrams,
  type Per100Values,
  type RecipeIngredientInput,
  round,
  scaleNutrients,
  sumNutrients,
} from "../../lib/nutrition";

export const FOOD_SOURCE_LABEL: Record<FoodSource, string> = {
  usda: "USDA",
  off: "Open Food Facts",
  user: "Собствена",
};

export const FOOD_SOURCE_TONE: Record<FoodSource, "forest" | "sun" | "coral"> = {
  usda: "forest",
  off: "sun",
  user: "coral",
};

export const OWN_FOOD_LICENSE = "Собствена храна";

export type NutritionView = {
  kcal: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  fiber_g: number | null;
  sugars_g: number | null;
  sodium_mg: number | null;
};

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message;
  }
  if (typeof error === "string" && error.trim() !== "") {
    return error;
  }
  return "Възникна неочаквана грешка. Опитай отново.";
}

export function normalizeBarcode(value: string): string {
  return value.trim().replace(/\s+/g, "");
}

export function newDraftKey(prefix: string): string {
  const uuid =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${uuid}`;
}

export function formatSourceDate(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  if (trimmed === "") {
    return "—";
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (match) {
    return `${match[3]}.${match[2]}.${match[1]}`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return "—";
  }
  const day = String(parsed.getDate()).padStart(2, "0");
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  return `${day}.${month}.${parsed.getFullYear()}`;
}

type IncompleteFoodFields = Pick<
  FoodRow,
  "protein_100g" | "carbs_100g" | "fat_100g" | "fiber_100g" | "sugars_100g" | "sodium_100g"
>;

export function hasIncompleteNutrition(food: IncompleteFoodFields): boolean {
  return [
    food.protein_100g,
    food.carbs_100g,
    food.fat_100g,
    food.fiber_100g,
    food.sugars_100g,
    food.sodium_100g,
  ].some((value) => value == null);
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

export function foodDisplayLabel(food: Pick<FoodRow, "name" | "brand">): string {
  const brand = food.brand?.trim();
  return brand ? `${food.name} (${brand})` : food.name;
}

export function nutritionViewFromFood(food: FoodRow): NutritionView {
  return {
    kcal: food.kcal_100g,
    protein_g: food.protein_100g,
    carbs_g: food.carbs_100g,
    fat_g: food.fat_100g,
    fiber_g: food.fiber_100g,
    sugars_g: food.sugars_100g,
    sodium_mg: food.sodium_100g,
  };
}

export function nutritionViewFromMacroValues(values: MacroValues): NutritionView {
  return {
    kcal: values.kcal,
    protein_g: values.protein_g,
    carbs_g: values.carbs_g,
    fat_g: values.fat_g,
    fiber_g: values.fiber_g,
    sugars_g: values.sugars_g,
    sodium_mg: values.sodium_mg,
  };
}

/**
 * Стойности за показване при избрано количество. За разлика от
 * `nutrientsForGrams` (който връща 0 за липсващ макрос, за да може да се
 * запише в дневника), тук липсващите стойности остават `null` и се показват
 * като „—“.
 */
export function displayNutrientsForGrams(food: FoodRow, grams: number): NutritionView {
  const scale = grams / 100;
  const scaled = (value: number | null) => (value == null ? null : round(value * scale, 1));
  return {
    kcal: round(food.kcal_100g * scale, 1),
    protein_g: scaled(food.protein_100g),
    carbs_g: scaled(food.carbs_100g),
    fat_g: scaled(food.fat_100g),
    fiber_g: scaled(food.fiber_100g),
    sugars_g: scaled(food.sugars_100g),
    sodium_mg: scaled(food.sodium_100g),
  };
}

export type NumberFieldResult =
  { state: "empty" } | { state: "invalid" } | { state: "value"; value: number };

const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

export function parseNumberField(raw: string): NumberFieldResult {
  const normalized = raw.trim().replace(",", ".");
  if (normalized === "") {
    return { state: "empty" };
  }
  if (!DECIMAL_PATTERN.test(normalized)) {
    return { state: "invalid" };
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? { state: "value", value } : { state: "invalid" };
}

export function numberInputValue(value: number | null | undefined): string {
  return value == null ? "" : String(value).replace(".", ",");
}

export function sanitizePositive(value: number, decimals = 3): number {
  const factor = 10 ** decimals;
  return Math.max(round(value, decimals), 1 / factor);
}

export function servingsForGrams(grams: number, servingGrams: number): number {
  const unit = servingGrams > 0 ? servingGrams : 100;
  return sanitizePositive(grams / unit, 3);
}

// --- Собствени храни -------------------------------------------------------

export type OwnServingDraft = {
  key: string;
  label: string;
  grams: string;
  isDefault: boolean;
};

export type OwnFoodDraft = {
  name: string;
  brand: string;
  barcode: string;
  category: string;
  aliases: string;
  kcal: string;
  protein: string;
  carbs: string;
  fat: string;
  fiber: string;
  sugars: string;
  sodium: string;
  salt: string;
  servings: OwnServingDraft[];
};

export type OwnFoodValues = {
  name: string;
  brand: string | null;
  barcode: string | null;
  category: string | null;
  aliases: string | null;
  kcal_100g: number;
  protein_100g: number | null;
  carbs_100g: number | null;
  fat_100g: number | null;
  fiber_100g: number | null;
  sugars_100g: number | null;
  sodium_100g: number | null;
  salt_100g: number | null;
  servings: Array<{ label: string; grams: number; isDefault: boolean }>;
};

export type OwnFoodErrors = {
  name?: string;
  kcal?: string;
  protein?: string;
  carbs?: string;
  fat?: string;
  fiber?: string;
  sugars?: string;
  sodium?: string;
  salt?: string;
  servings?: string;
};

export function createOwnServingDraft(isDefault = false): OwnServingDraft {
  return { key: newDraftKey("serving"), label: "", grams: "", isDefault };
}

export function emptyOwnFoodDraft(): OwnFoodDraft {
  return {
    name: "",
    brand: "",
    barcode: "",
    category: "",
    aliases: "",
    kcal: "",
    protein: "",
    carbs: "",
    fat: "",
    fiber: "",
    sugars: "",
    sodium: "",
    salt: "",
    servings: [],
  };
}

export function ownFoodDraftFromFood(food: FoodRow, servings: FoodServingRow[] = []): OwnFoodDraft {
  return {
    name: food.name,
    brand: food.brand ?? "",
    barcode: food.barcode ?? "",
    category: food.category ?? "",
    aliases: food.aliases ?? "",
    kcal: numberInputValue(food.kcal_100g),
    protein: numberInputValue(food.protein_100g),
    carbs: numberInputValue(food.carbs_100g),
    fat: numberInputValue(food.fat_100g),
    fiber: numberInputValue(food.fiber_100g),
    sugars: numberInputValue(food.sugars_100g),
    sodium: numberInputValue(food.sodium_100g),
    salt: numberInputValue(food.salt_100g),
    servings: servings.map((serving) => ({
      key: `serving-${serving.id}`,
      label: serving.label,
      grams: numberInputValue(serving.grams),
      isDefault: serving.is_default === 1,
    })),
  };
}

type OptionalNumberMessages = { invalid: string; negative: string };

function readOptionalNumber(
  raw: string,
  messages: OptionalNumberMessages,
): { value: number | null; error?: string } {
  const parsed = parseNumberField(raw);
  if (parsed.state === "empty") {
    return { value: null };
  }
  if (parsed.state === "invalid") {
    return { value: null, error: messages.invalid };
  }
  if (parsed.value < 0) {
    return { value: null, error: messages.negative };
  }
  return { value: parsed.value };
}

export function validateOwnFoodDraft(draft: OwnFoodDraft): {
  values: OwnFoodValues | null;
  errors: OwnFoodErrors;
} {
  const errors: OwnFoodErrors = {};
  const name = draft.name.trim();
  if (name === "") {
    errors.name = "Въведи име на храната.";
  }

  let kcal = 0;
  const kcalParsed = parseNumberField(draft.kcal);
  if (kcalParsed.state === "empty") {
    errors.kcal = "Въведи калориите за 100 г.";
  } else if (kcalParsed.state === "invalid") {
    errors.kcal = "Калориите трябва да са число.";
  } else if (kcalParsed.value < 0) {
    errors.kcal = "Калориите не може да са отрицателни.";
  } else {
    kcal = kcalParsed.value;
  }

  const protein = readOptionalNumber(draft.protein, {
    invalid: "Протеинът трябва да е число.",
    negative: "Протеинът не може да е отрицателен.",
  });
  if (protein.error) {
    errors.protein = protein.error;
  }
  const carbs = readOptionalNumber(draft.carbs, {
    invalid: "Въглехидратите трябва да са число.",
    negative: "Въглехидратите не може да са отрицателни.",
  });
  if (carbs.error) {
    errors.carbs = carbs.error;
  }
  const fat = readOptionalNumber(draft.fat, {
    invalid: "Мазнините трябва да са число.",
    negative: "Мазнините не може да са отрицателни.",
  });
  if (fat.error) {
    errors.fat = fat.error;
  }
  const fiber = readOptionalNumber(draft.fiber, {
    invalid: "Фибрите трябва да са число.",
    negative: "Фибрите не може да са отрицателни.",
  });
  if (fiber.error) {
    errors.fiber = fiber.error;
  }
  const sugars = readOptionalNumber(draft.sugars, {
    invalid: "Захарите трябва да са число.",
    negative: "Захарите не може да са отрицателни.",
  });
  if (sugars.error) {
    errors.sugars = sugars.error;
  }
  const sodium = readOptionalNumber(draft.sodium, {
    invalid: "Натрият трябва да е число.",
    negative: "Натрият не може да е отрицателен.",
  });
  if (sodium.error) {
    errors.sodium = sodium.error;
  }
  const salt = readOptionalNumber(draft.salt, {
    invalid: "Солта трябва да е число.",
    negative: "Солта не може да е отрицателна.",
  });
  if (salt.error) {
    errors.salt = salt.error;
  }

  const parsedServings: Array<{ label: string; grams: number; isDefault: boolean }> = [];
  for (const row of draft.servings) {
    const label = row.label.trim();
    const gramsRaw = row.grams.trim();
    if (label === "" && gramsRaw === "") {
      continue;
    }
    if (label === "") {
      errors.servings = "Всяка порция трябва да има име.";
      continue;
    }
    if (gramsRaw === "") {
      errors.servings = `Въведи грамаж за порция „${label}“.`;
      continue;
    }
    const grams = parseNumberField(gramsRaw);
    if (grams.state !== "value" || grams.value <= 0) {
      errors.servings = `Грамажът на порция „${label}“ трябва да е число по-голямо от 0.`;
      continue;
    }
    parsedServings.push({ label, grams: grams.value, isDefault: row.isDefault });
  }

  let seenDefault = false;
  const servings = parsedServings.map((serving) => {
    const isDefault = serving.isDefault && !seenDefault;
    if (isDefault) {
      seenDefault = true;
    }
    return { ...serving, isDefault };
  });

  if (Object.keys(errors).length > 0) {
    return { values: null, errors };
  }

  const aliasList = draft.aliases
    .split(",")
    .map((alias) => alias.trim())
    .filter((alias) => alias !== "");
  const barcode = normalizeBarcode(draft.barcode);
  const brand = draft.brand.trim();
  const category = draft.category.trim();

  return {
    values: {
      name,
      brand: brand === "" ? null : brand,
      barcode: barcode === "" ? null : barcode,
      category: category === "" ? null : category,
      aliases: aliasList.length === 0 ? null : aliasList.join(", "),
      kcal_100g: kcal,
      protein_100g: protein.value,
      carbs_100g: carbs.value,
      fat_100g: fat.value,
      fiber_100g: fiber.value,
      sugars_100g: sugars.value,
      sodium_100g: sodium.value,
      salt_100g: salt.value,
      servings,
    },
    errors,
  };
}

export function macroKcal(macros: {
  protein_g?: number | null;
  carbs_g?: number | null;
  fat_g?: number | null;
}): number {
  return round(
    (macros.protein_g ?? 0) * 4 + (macros.carbs_g ?? 0) * 4 + (macros.fat_g ?? 0) * 9,
    1,
  );
}

export function ownFoodMismatchWarningFromDraft(draft: OwnFoodDraft): string | null {
  const kcal = parseNumberField(draft.kcal);
  if (kcal.state !== "value" || kcal.value < 0) {
    return null;
  }
  const protein = parseNumberField(draft.protein);
  const carbs = parseNumberField(draft.carbs);
  const fat = parseNumberField(draft.fat);
  const macros = {
    protein_g: protein.state === "value" && protein.value >= 0 ? protein.value : null,
    carbs_g: carbs.state === "value" && carbs.value >= 0 ? carbs.value : null,
    fat_g: fat.state === "value" && fat.value >= 0 ? fat.value : null,
  };
  if (macros.protein_g == null && macros.carbs_g == null && macros.fat_g == null) {
    return null;
  }
  if (!isMacroMismatch(kcal.value, macros)) {
    return null;
  }
  return `Калориите (${formatNutrient(kcal.value, 0)} kcal) не съответстват на макросите (≈ ${formatNutrient(macroKcal(macros), 0)} kcal). Провери стойностите — нищо не се коригира автоматично.`;
}

export function convertKjToKcal(rawKj: string): { kcal: number | null; error: string | null } {
  const parsed = parseNumberField(rawKj);
  if (parsed.state === "empty") {
    return { kcal: null, error: "Въведи енергия в kJ." };
  }
  if (parsed.state === "invalid") {
    return { kcal: null, error: "Енергията в kJ трябва да е число." };
  }
  if (parsed.value < 0) {
    return { kcal: null, error: "Енергията не може да е отрицателна." };
  }
  return { kcal: kjToKcal(parsed.value), error: null };
}

export type PerServingConversionDraft = {
  kcal: string;
  protein: string;
  carbs: string;
  fat: string;
  fiber: string;
  servingGrams: string;
};

export type PerServingConversionErrors = Partial<
  Record<"kcal" | "protein" | "carbs" | "fat" | "fiber" | "servingGrams", string>
>;

export type Per100ConversionValues = {
  kcal_100g: number;
  protein_100g: number | null;
  carbs_100g: number | null;
  fat_100g: number | null;
  fiber_100g: number | null;
};

export function convertPerServingToPer100gDraft(draft: PerServingConversionDraft): {
  values: Per100ConversionValues | null;
  errors: PerServingConversionErrors;
} {
  const errors: PerServingConversionErrors = {};

  let servingGrams = 0;
  const gramsParsed = parseNumberField(draft.servingGrams);
  if (gramsParsed.state === "empty") {
    errors.servingGrams = "Въведи грамаж на порцията.";
  } else if (gramsParsed.state === "invalid" || gramsParsed.value <= 0) {
    errors.servingGrams = "Грамажът на порцията трябва да е число по-голямо от 0.";
  } else {
    servingGrams = gramsParsed.value;
  }

  let kcal = 0;
  const kcalParsed = parseNumberField(draft.kcal);
  if (kcalParsed.state === "empty") {
    errors.kcal = "Въведи калориите за една порция.";
  } else if (kcalParsed.state === "invalid") {
    errors.kcal = "Калориите за порция трябва да са число.";
  } else if (kcalParsed.value < 0) {
    errors.kcal = "Калориите не може да са отрицателни.";
  } else {
    kcal = kcalParsed.value;
  }

  const protein = readOptionalNumber(draft.protein, {
    invalid: "Протеинът за порция трябва да е число.",
    negative: "Протеинът не може да е отрицателен.",
  });
  if (protein.error) {
    errors.protein = protein.error;
  }
  const carbs = readOptionalNumber(draft.carbs, {
    invalid: "Въглехидратите за порция трябва да са число.",
    negative: "Въглехидратите не може да са отрицателни.",
  });
  if (carbs.error) {
    errors.carbs = carbs.error;
  }
  const fat = readOptionalNumber(draft.fat, {
    invalid: "Мазнините за порция трябва да са число.",
    negative: "Мазнините не може да са отрицателни.",
  });
  if (fat.error) {
    errors.fat = fat.error;
  }
  const fiber = readOptionalNumber(draft.fiber, {
    invalid: "Фибрите за порция трябва да са число.",
    negative: "Фибрите не може да са отрицателни.",
  });
  if (fiber.error) {
    errors.fiber = fiber.error;
  }

  if (Object.keys(errors).length > 0) {
    return { values: null, errors };
  }

  const toPer100 = (value: number | null) =>
    value == null ? null : round((value * 100) / servingGrams, 1);

  return {
    values: {
      kcal_100g: round((kcal * 100) / servingGrams, 1),
      protein_100g: toPer100(protein.value),
      carbs_100g: toPer100(carbs.value),
      fat_100g: toPer100(fat.value),
      fiber_100g: toPer100(fiber.value),
    },
    errors,
  };
}

// --- Рецепти ----------------------------------------------------------------

export type RecipeIngredientDraft = {
  key: string;
  mode: "catalog" | "manual";
  foodId: number | null;
  food: FoodRow | null;
  search: string;
  label: string;
  grams: string;
  kcal100: string;
  protein100: string;
  carbs100: string;
  fat100: string;
  fiber100: string;
};

export type RecipeDraft = {
  name: string;
  description: string;
  servingsCount: string;
  ingredients: RecipeIngredientDraft[];
};

export type IngredientPreview = {
  label: string;
  grams: number | null;
  nutrients: MacroValues | null;
  per100: RecipeIngredientInput | null;
  error: string | null;
};

export type RecipeIngredientValues = {
  foodId: number | null;
  label: string;
  grams: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
};

export type RecipeValues = {
  name: string;
  description: string | null;
  servingsCount: number;
  ingredients: RecipeIngredientValues[];
  total: MacroValues;
  perServing: MacroValues;
};

export type RecipeErrors = {
  name?: string;
  servingsCount?: string;
  ingredients?: string;
  rows: Record<string, string>;
};

export function emptyIngredientDraft(
  mode: "catalog" | "manual" = "catalog",
): RecipeIngredientDraft {
  return {
    key: newDraftKey("ingredient"),
    mode,
    foodId: null,
    food: null,
    search: "",
    label: "",
    grams: "",
    kcal100: "",
    protein100: "",
    carbs100: "",
    fat100: "",
    fiber100: "",
  };
}

export function emptyRecipeDraft(): RecipeDraft {
  return {
    name: "",
    description: "",
    servingsCount: "1",
    ingredients: [emptyIngredientDraft()],
  };
}

export function ingredientToManual(row: RecipeIngredientDraft): RecipeIngredientDraft {
  const food = row.food;
  if (!food) {
    return { ...row, mode: "manual" };
  }
  return {
    ...row,
    mode: "manual",
    label: foodDisplayLabel(food),
    kcal100: numberInputValue(food.kcal_100g),
    protein100: numberInputValue(food.protein_100g),
    carbs100: numberInputValue(food.carbs_100g),
    fat100: numberInputValue(food.fat_100g),
    fiber100: numberInputValue(food.fiber_100g),
  };
}

export function recipeIngredientDraftFromRow(
  row: RecipeIngredientRow,
  food: FoodRow | null,
): RecipeIngredientDraft {
  if (row.food_id != null && food != null) {
    return {
      key: `ingredient-${row.id}`,
      mode: "catalog",
      foodId: food.id,
      food,
      search: "",
      label: foodDisplayLabel(food),
      grams: numberInputValue(row.grams),
      kcal100: "",
      protein100: "",
      carbs100: "",
      fat100: "",
      fiber100: "",
    };
  }
  const kcalPer100 = numberInputValue(round((row.kcal * 100) / row.grams, 4));
  const proteinPer100 = numberInputValue(round((row.protein_g * 100) / row.grams, 4));
  const carbsPer100 = numberInputValue(round((row.carbs_g * 100) / row.grams, 4));
  const fatPer100 = numberInputValue(round((row.fat_g * 100) / row.grams, 4));
  const fiberPer100 =
    row.fiber_g == null ? "" : numberInputValue(round((row.fiber_g * 100) / row.grams, 4));
  return {
    key: `ingredient-${row.id}`,
    mode: "manual",
    foodId: null,
    food: null,
    search: "",
    label: row.label,
    grams: numberInputValue(row.grams),
    kcal100: kcalPer100,
    protein100: proteinPer100,
    carbs100: carbsPer100,
    fat100: fatPer100,
    fiber100: fiberPer100,
  };
}

export function initialRecipeDraft(
  recipe: RecipeRow | null,
  ingredients: RecipeIngredientRow[],
  foodsById: Map<number, FoodRow>,
): RecipeDraft {
  if (!recipe) {
    return emptyRecipeDraft();
  }
  return {
    name: recipe.name,
    description: recipe.description ?? "",
    servingsCount: numberInputValue(recipe.servings_count),
    ingredients: ingredients.map((row) =>
      recipeIngredientDraftFromRow(
        row,
        row.food_id != null ? (foodsById.get(row.food_id) ?? null) : null,
      ),
    ),
  };
}

export function previewRecipeIngredient(row: RecipeIngredientDraft): IngredientPreview {
  const label =
    row.mode === "catalog" ? (row.food ? foodDisplayLabel(row.food) : "") : row.label.trim();
  const gramsParsed = parseNumberField(row.grams);
  if (gramsParsed.state !== "value" || gramsParsed.value <= 0) {
    return {
      label,
      grams: null,
      nutrients: null,
      per100: null,
      error: "Грамовете трябва да са число по-голямо от 0.",
    };
  }
  const grams = gramsParsed.value;

  if (row.mode === "catalog") {
    if (!row.food) {
      return {
        label,
        grams,
        nutrients: null,
        per100: null,
        error: "Избери храна от каталога или превключи на ръчно въвеждане.",
      };
    }
    return {
      label,
      grams,
      nutrients: nutrientsForGrams(per100FromFood(row.food), grams),
      per100: {
        label,
        grams,
        kcal_100g: row.food.kcal_100g,
        protein_100g: row.food.protein_100g,
        carbs_100g: row.food.carbs_100g,
        fat_100g: row.food.fat_100g,
        fiber_100g: row.food.fiber_100g,
      },
      error: null,
    };
  }

  if (label === "") {
    return { label, grams, nutrients: null, per100: null, error: "Въведи име на съставката." };
  }
  const kcal100 = parseNumberField(row.kcal100);
  if (kcal100.state !== "value" || kcal100.value < 0) {
    return {
      label,
      grams,
      nutrients: null,
      per100: null,
      error: "Въведи калории за 100 г — число, по-голямо или равно на 0.",
    };
  }
  const protein = readOptionalNumber(row.protein100, {
    invalid: "Протеинът за 100 г трябва да е число.",
    negative: "Протеинът за 100 г не може да е отрицателен.",
  });
  const carbs = readOptionalNumber(row.carbs100, {
    invalid: "Въглехидратите за 100 г трябва да са число.",
    negative: "Въглехидратите за 100 г не може да са отрицателни.",
  });
  const fat = readOptionalNumber(row.fat100, {
    invalid: "Мазнините за 100 г трябва да са число.",
    negative: "Мазнините за 100 г не може да са отрицателни.",
  });
  const fiber = readOptionalNumber(row.fiber100, {
    invalid: "Фибрите за 100 г трябва да са число.",
    negative: "Фибрите за 100 г не може да са отрицателни.",
  });
  const firstError = protein.error ?? carbs.error ?? fat.error ?? fiber.error ?? null;
  if (firstError) {
    return { label, grams, nutrients: null, per100: null, error: firstError };
  }
  const per100: RecipeIngredientInput = {
    label,
    grams,
    kcal_100g: kcal100.value,
    protein_100g: protein.value,
    carbs_100g: carbs.value,
    fat_100g: fat.value,
    fiber_100g: fiber.value,
  };
  return {
    label,
    grams,
    nutrients: nutrientsForGrams(
      {
        kcal_100g: per100.kcal_100g,
        protein_100g: per100.protein_100g,
        carbs_100g: per100.carbs_100g,
        fat_100g: per100.fat_100g,
        fiber_100g: per100.fiber_100g,
        sugars_100g: null,
        sodium_100g: null,
      },
      grams,
    ),
    per100,
    error: null,
  };
}

export function validateRecipeDraft(draft: RecipeDraft): {
  values: RecipeValues | null;
  errors: RecipeErrors;
  previews: Record<string, IngredientPreview>;
} {
  const errors: RecipeErrors = { rows: {} };
  const previews: Record<string, IngredientPreview> = {};

  const name = draft.name.trim();
  if (name === "") {
    errors.name = "Въведи име на рецептата.";
  }

  let servingsCount = 0;
  const servingsParsed = parseNumberField(draft.servingsCount);
  if (servingsParsed.state === "empty") {
    errors.servingsCount = "Въведи брой порции.";
  } else if (servingsParsed.state === "invalid" || servingsParsed.value <= 0) {
    errors.servingsCount = "Броят порции трябва да е число по-голямо от 0.";
  } else {
    servingsCount = servingsParsed.value;
  }

  if (draft.ingredients.length === 0) {
    errors.ingredients = "Добави поне една съставка.";
  }

  for (const row of draft.ingredients) {
    const preview = previewRecipeIngredient(row);
    previews[row.key] = preview;
    if (preview.error) {
      errors.rows[row.key] = preview.error;
    }
  }

  if (
    errors.name ||
    errors.servingsCount ||
    errors.ingredients ||
    Object.keys(errors.rows).length > 0
  ) {
    return { values: null, errors, previews };
  }

  const inputs: RecipeIngredientInput[] = [];
  const foodIds: Array<number | null> = [];
  for (const row of draft.ingredients) {
    const preview = previews[row.key];
    if (preview?.per100) {
      inputs.push(preview.per100);
      foodIds.push(row.mode === "catalog" && row.food ? row.food.id : null);
    }
  }

  const result = calculateRecipe(inputs, servingsCount);
  const ingredientValues: RecipeIngredientValues[] = result.ingredients.map(
    (ingredient, index) => ({
      foodId: foodIds[index] ?? null,
      label: ingredient.label,
      grams: ingredient.grams,
      kcal: ingredient.nutrients.kcal,
      protein_g: ingredient.nutrients.protein_g,
      carbs_g: ingredient.nutrients.carbs_g,
      fat_g: ingredient.nutrients.fat_g,
      fiber_g: ingredient.nutrients.fiber_g,
    }),
  );

  const description = draft.description.trim();
  return {
    values: {
      name,
      description: description === "" ? null : description,
      servingsCount,
      ingredients: ingredientValues,
      total: result.total,
      perServing: result.perServing,
    },
    errors,
    previews,
  };
}

export function recipeSummary(
  recipe: Pick<RecipeRow, "servings_count">,
  ingredients: RecipeIngredientRow[],
): { total: MacroValues; perServing: MacroValues } {
  const total = sumNutrients(
    ingredients.map((row) => ({
      kcal: row.kcal,
      protein_g: row.protein_g,
      carbs_g: row.carbs_g,
      fat_g: row.fat_g,
      fiber_g: row.fiber_g,
      sugars_g: null,
      sodium_mg: null,
    })),
  );
  return {
    total,
    perServing: scaleNutrients(total, 1 / recipe.servings_count),
  };
}

// --- Ястия ------------------------------------------------------------------

export type SavedMealItemType = "food" | "recipe";

export type SavedMealSnapshotItem = {
  itemType: SavedMealItemType;
  foodId: number | null;
  recipeId: number | null;
  label: string;
  servings: number;
  grams: number | null;
  nutrition: MacroValues;
};

export type SavedMealItemDraft = {
  key: string;
  mode: "food" | "recipe" | "snapshot";
  foodId: number | null;
  food: FoodRow | null;
  recipeId: number | null;
  quantity: string;
  search: string;
  snapshot: SavedMealSnapshotItem | null;
};

export type SavedMealDraft = {
  name: string;
  items: SavedMealItemDraft[];
};

export type RecipeLookupEntry = { name: string; perServing: MacroValues };
export type RecipeLookup = Map<number, RecipeLookupEntry>;

export type SavedMealItemPreview = {
  label: string;
  servings: number | null;
  grams: number | null;
  nutrients: MacroValues | null;
  error: string | null;
};

export type SavedMealItemValues = {
  itemType: SavedMealItemType;
  foodId: number | null;
  recipeId: number | null;
  label: string;
  servings: number;
  grams: number | null;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number | null;
};

export type SavedMealValues = {
  name: string;
  items: SavedMealItemValues[];
  total: MacroValues;
};

export type SavedMealErrors = {
  name?: string;
  items?: string;
  rows: Record<string, string>;
};

export function emptySavedMealItemDraft(mode: "food" | "recipe" = "food"): SavedMealItemDraft {
  return {
    key: newDraftKey("meal-item"),
    mode,
    foodId: null,
    food: null,
    recipeId: null,
    quantity: mode === "food" ? "100" : "1",
    search: "",
    snapshot: null,
  };
}

export function emptySavedMealDraft(): SavedMealDraft {
  return { name: "", items: [emptySavedMealItemDraft("food")] };
}

export function savedMealItemDraftFromRow(
  row: SavedMealItemRow,
  food: FoodRow | null,
  recipeLookup: RecipeLookup,
): SavedMealItemDraft {
  if (row.item_type === "food" && food != null && row.grams != null) {
    return {
      key: `meal-item-${row.id}`,
      mode: "food",
      foodId: food.id,
      food,
      recipeId: null,
      quantity: numberInputValue(row.grams),
      search: "",
      snapshot: null,
    };
  }
  if (row.item_type === "recipe" && row.recipe_id != null && recipeLookup.has(row.recipe_id)) {
    return {
      key: `meal-item-${row.id}`,
      mode: "recipe",
      foodId: null,
      food: null,
      recipeId: row.recipe_id,
      quantity: numberInputValue(row.servings),
      search: "",
      snapshot: null,
    };
  }
  return {
    key: `meal-item-${row.id}`,
    mode: "snapshot",
    foodId: null,
    food: null,
    recipeId: null,
    quantity: "",
    search: "",
    snapshot: {
      itemType: row.item_type,
      foodId: row.food_id,
      recipeId: row.recipe_id,
      label: row.label,
      servings: row.servings,
      grams: row.grams,
      nutrition: {
        kcal: row.kcal,
        protein_g: row.protein_g,
        carbs_g: row.carbs_g,
        fat_g: row.fat_g,
        fiber_g: row.fiber_g,
        sugars_g: null,
        sodium_mg: null,
      },
    },
  };
}

export function initialSavedMealDraft(
  meal: SavedMealRow | null,
  items: SavedMealItemRow[],
  foodsById: Map<number, FoodRow>,
  recipeLookup: RecipeLookup,
): SavedMealDraft {
  if (!meal) {
    return emptySavedMealDraft();
  }
  return {
    name: meal.name,
    items: items.map((row) =>
      savedMealItemDraftFromRow(
        row,
        row.food_id != null ? (foodsById.get(row.food_id) ?? null) : null,
        recipeLookup,
      ),
    ),
  };
}

export function previewSavedMealItem(
  item: SavedMealItemDraft,
  recipeLookup: RecipeLookup,
): SavedMealItemPreview {
  if (item.mode === "snapshot") {
    if (!item.snapshot) {
      return {
        label: "",
        servings: null,
        grams: null,
        nutrients: null,
        error: "Липсват запазените стойности на елемента.",
      };
    }
    return {
      label: item.snapshot.label,
      servings: item.snapshot.servings,
      grams: item.snapshot.grams,
      nutrients: item.snapshot.nutrition,
      error: null,
    };
  }

  const label = item.mode === "food" && item.food ? foodDisplayLabel(item.food) : "";
  const quantityParsed = parseNumberField(item.quantity);
  if (quantityParsed.state !== "value" || quantityParsed.value <= 0) {
    return {
      label,
      servings: null,
      grams: null,
      nutrients: null,
      error:
        item.mode === "food"
          ? "Количеството трябва да е число по-голямо от 0."
          : "Броят порции трябва да е число по-голямо от 0.",
    };
  }
  const quantity = quantityParsed.value;

  if (item.mode === "food") {
    if (!item.food) {
      return {
        label: "",
        servings: null,
        grams: null,
        nutrients: null,
        error: "Избери храна от каталога.",
      };
    }
    const grams = round(quantity, 2);
    if (grams <= 0) {
      return {
        label,
        servings: null,
        grams: null,
        nutrients: null,
        error: "Количеството трябва да е поне 0,01 г.",
      };
    }
    return {
      label,
      servings: sanitizePositive(grams / 100, 4),
      grams,
      nutrients: nutrientsForGrams(per100FromFood(item.food), grams),
      error: null,
    };
  }

  if (item.recipeId == null) {
    return { label: "", servings: null, grams: null, nutrients: null, error: "Избери рецепта." };
  }
  const recipe = recipeLookup.get(item.recipeId);
  if (!recipe) {
    return {
      label: "",
      servings: null,
      grams: null,
      nutrients: null,
      error: "Рецептата не е намерена. Избери друга.",
    };
  }
  return {
    label: recipe.name,
    servings: sanitizePositive(quantity, 4),
    grams: null,
    nutrients: scaleNutrients(recipe.perServing, quantity),
    error: null,
  };
}

export function validateSavedMealDraft(
  draft: SavedMealDraft,
  recipeLookup: RecipeLookup,
): {
  values: SavedMealValues | null;
  errors: SavedMealErrors;
  previews: Record<string, SavedMealItemPreview>;
} {
  const errors: SavedMealErrors = { rows: {} };
  const previews: Record<string, SavedMealItemPreview> = {};

  const name = draft.name.trim();
  if (name === "") {
    errors.name = "Въведи име на ястието.";
  }
  if (draft.items.length === 0) {
    errors.items = "Добави поне един елемент.";
  }

  for (const item of draft.items) {
    const preview = previewSavedMealItem(item, recipeLookup);
    previews[item.key] = preview;
    if (preview.error) {
      errors.rows[item.key] = preview.error;
    }
  }

  if (errors.name || errors.items || Object.keys(errors.rows).length > 0) {
    return { values: null, errors, previews };
  }

  const items: SavedMealItemValues[] = [];
  for (const item of draft.items) {
    const preview = previews[item.key];
    if (!preview?.nutrients) {
      return { values: null, errors, previews };
    }
    const nutrients = preview.nutrients;

    if (item.mode === "snapshot" && item.snapshot) {
      items.push({
        itemType: item.snapshot.itemType,
        foodId: item.snapshot.foodId,
        recipeId: item.snapshot.recipeId,
        label: item.snapshot.label,
        servings: sanitizePositive(item.snapshot.servings, 4),
        grams: item.snapshot.grams,
        kcal: item.snapshot.nutrition.kcal,
        protein_g: item.snapshot.nutrition.protein_g,
        carbs_g: item.snapshot.nutrition.carbs_g,
        fat_g: item.snapshot.nutrition.fat_g,
        fiber_g: item.snapshot.nutrition.fiber_g,
      });
      continue;
    }

    if (item.mode === "food" && item.food) {
      items.push({
        itemType: "food",
        foodId: item.food.id,
        recipeId: null,
        label: preview.label,
        servings: preview.servings ?? 1,
        grams: preview.grams,
        kcal: nutrients.kcal,
        protein_g: nutrients.protein_g,
        carbs_g: nutrients.carbs_g,
        fat_g: nutrients.fat_g,
        fiber_g: nutrients.fiber_g,
      });
      continue;
    }

    items.push({
      itemType: "recipe",
      foodId: null,
      recipeId: item.recipeId,
      label: preview.label,
      servings: preview.servings ?? 1,
      grams: null,
      kcal: nutrients.kcal,
      protein_g: nutrients.protein_g,
      carbs_g: nutrients.carbs_g,
      fat_g: nutrients.fat_g,
      fiber_g: nutrients.fiber_g,
    });
  }

  const total = sumNutrients(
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

  return { values: { name, items, total }, errors, previews };
}

export function savedMealTotal(items: SavedMealItemRow[]): MacroValues {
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

export function buildRecipeLookup(
  recipes: RecipeRow[],
  ingredients: RecipeIngredientRow[],
): RecipeLookup {
  const byRecipe = new Map<number, RecipeIngredientRow[]>();
  for (const row of ingredients) {
    const list = byRecipe.get(row.recipe_id);
    if (list) {
      list.push(row);
    } else {
      byRecipe.set(row.recipe_id, [row]);
    }
  }
  const lookup: RecipeLookup = new Map();
  for (const recipe of recipes) {
    const { perServing } = recipeSummary(recipe, byRecipe.get(recipe.id) ?? []);
    lookup.set(recipe.id, { name: recipe.name, perServing });
  }
  return lookup;
}

// --- Дневник ----------------------------------------------------------------

export type DiaryEntryInsert = {
  date: string;
  mealId: number;
  sourceType: "food" | "recipe" | "saved_meal";
  sourceId: number | null;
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
};

export function buildFoodDiaryInsert(input: {
  food: FoodRow;
  date: string;
  mealId: number;
  servings: number;
  grams: number;
  details?: string | null;
}): DiaryEntryInsert {
  const grams = Math.max(round(input.grams, 1), 0.1);
  const nutrients = nutrientsForGrams(per100FromFood(input.food), grams);
  const brand = input.food.brand?.trim();
  const defaultDetails = `${formatNutrient(grams, 1)} г${brand ? ` · ${brand}` : ""}`;
  return {
    date: input.date,
    mealId: input.mealId,
    sourceType: "food",
    sourceId: input.food.id,
    label: input.food.name,
    details: input.details ?? defaultDetails,
    servings: sanitizePositive(input.servings, 3),
    grams,
    kcal: nutrients.kcal,
    protein_g: nutrients.protein_g,
    carbs_g: nutrients.carbs_g,
    fat_g: nutrients.fat_g,
    fiber_g: nutrients.fiber_g,
    sugars_g: nutrients.sugars_g,
    sodium_mg: nutrients.sodium_mg,
  };
}

export function buildRecipeDiaryInsert(input: {
  recipe: Pick<RecipeRow, "id" | "name">;
  perServing: MacroValues;
  date: string;
  mealId: number;
  servings: number;
}): DiaryEntryInsert {
  const servings = sanitizePositive(input.servings, 3);
  const nutrients = scaleNutrients(input.perServing, servings);
  return {
    date: input.date,
    mealId: input.mealId,
    sourceType: "recipe",
    sourceId: input.recipe.id,
    label: input.recipe.name,
    details: `${formatNutrient(servings, 2)} порц. от рецепта`,
    servings,
    grams: null,
    kcal: nutrients.kcal,
    protein_g: nutrients.protein_g,
    carbs_g: nutrients.carbs_g,
    fat_g: nutrients.fat_g,
    fiber_g: nutrients.fiber_g,
    sugars_g: null,
    sodium_mg: null,
  };
}

export function buildSavedMealDiaryInsert(input: {
  savedMeal: Pick<SavedMealRow, "id" | "name">;
  total: MacroValues;
  date: string;
  mealId: number;
  count: number;
}): DiaryEntryInsert {
  const count = sanitizePositive(input.count, 3);
  const nutrients = scaleNutrients(input.total, count);
  return {
    date: input.date,
    mealId: input.mealId,
    sourceType: "saved_meal",
    sourceId: input.savedMeal.id,
    label: input.savedMeal.name,
    details: `${formatNutrient(count, 2)} × ястие`,
    servings: count,
    grams: null,
    kcal: nutrients.kcal,
    protein_g: nutrients.protein_g,
    carbs_g: nutrients.carbs_g,
    fat_g: nutrients.fat_g,
    fiber_g: nutrients.fiber_g,
    sugars_g: null,
    sodium_mg: null,
  };
}

export function pickDefaultMealId(slots: Array<Pick<MealSlotRow, "id" | "key">>): number | null {
  if (slots.length === 0) {
    return null;
  }
  const lunch = slots.find((slot) => slot.key === "lunch");
  return (lunch ?? slots[0]).id;
}
