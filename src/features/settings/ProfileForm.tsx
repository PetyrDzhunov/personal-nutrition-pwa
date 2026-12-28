import { zodResolver } from "@hookform/resolvers/zod";
import { Calculator, Save } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Alert, Badge, Button, Field, Input, Select, Stat } from "../../components/ui";
import { dbBatch } from "../../db/client";
import { useDbInvalidate } from "../../db/hooks";
import type { GoalsRow, GoalType, ProfileRow, Sex, WeightRow } from "../../db/models";
import type { BatchStatement } from "../../db/types";
import { formatDisplayDate, todayIso } from "../../lib/dates";
import {
  ACTIVITY_LEVELS,
  type ActivityLevel,
  calculateBmr,
  calculateCalorieTarget,
  calculateTdee,
  DEFAULT_MACRO_PERCENTAGES,
  formatNutrient,
  lowCalorieWarning,
  type MacroPercentages,
  macroGramsFromPercent,
  macroPercentagesFromGrams,
  round,
} from "../../lib/nutrition";

export type ProfileFormMode = "settings" | "onboarding";

export type ProfileFormProps = {
  mode: ProfileFormMode;
  profile?: ProfileRow | null;
  activeGoal?: GoalsRow | null;
  latestWeight?: WeightRow | null;
  earliestWeight?: WeightRow | null;
  onSaved?: () => void;
  onCancel?: () => void;
};

const MACRO_KEYS = ["protein", "carbs", "fat"] as const;
type MacroKey = (typeof MACRO_KEYS)[number];

const PERCENT_FIELD: Record<MacroKey, "proteinPercent" | "carbsPercent" | "fatPercent"> = {
  protein: "proteinPercent",
  carbs: "carbsPercent",
  fat: "fatPercent",
};

const GRAM_FIELD: Record<MacroKey, "proteinG" | "carbsG" | "fatG"> = {
  protein: "proteinG",
  carbs: "carbsG",
  fat: "fatG",
};

const MACRO_ROWS: ReadonlyArray<{ key: MacroKey; label: string }> = [
  { key: "protein", label: "Протеин" },
  { key: "carbs", label: "Въглехидрати" },
  { key: "fat", label: "Мазнини" },
];

const PROFILE_UPSERT_SQL = `
  INSERT INTO profile (
    id, display_name, age_years, sex, height_cm, activity_level, goal_type,
    target_weight_kg, weekly_rate_kg, water_goal_ml, onboarding_complete, created_at, updated_at
  ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  ON CONFLICT (id) DO UPDATE SET
    display_name = excluded.display_name,
    age_years = excluded.age_years,
    sex = excluded.sex,
    height_cm = excluded.height_cm,
    activity_level = excluded.activity_level,
    goal_type = excluded.goal_type,
    target_weight_kg = excluded.target_weight_kg,
    weekly_rate_kg = excluded.weekly_rate_kg,
    water_goal_ml = excluded.water_goal_ml,
    onboarding_complete = 1,
    updated_at = excluded.updated_at
`;

const WEIGHT_UPSERT_SQL = `
  INSERT INTO weights (date, weight_kg, note, created_at, updated_at)
  VALUES (?, ?, NULL, ?, ?)
  ON CONFLICT (date) DO UPDATE SET weight_kg = excluded.weight_kg, updated_at = excluded.updated_at
`;

const GOAL_UPSERT_SQL = `
  INSERT INTO goals (effective_from, calories, protein_g, carbs_g, fat_g, created_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT (effective_from) DO UPDATE SET
    calories = excluded.calories,
    protein_g = excluded.protein_g,
    carbs_g = excluded.carbs_g,
    fat_g = excluded.fat_g
`;

function normalizeNumberText(raw: string): string {
  return raw.trim().replace(",", ".");
}

function parseTextNumber(raw: string): number | null {
  const normalized = normalizeNumberText(raw);
  if (normalized === "") {
    return null;
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function requireNumber(raw: string): number {
  const value = parseTextNumber(raw);
  if (value === null) {
    throw new Error("Невалидно число във формата.");
  }
  return value;
}

function formatInputNumber(value: number, decimals = 1): string {
  return String(round(value, decimals));
}

function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/** Rounds percentages to one decimal and nudges the largest one so they sum to 100. */
function normalizePercentages(values: MacroPercentages): MacroPercentages {
  const result: MacroPercentages = {
    protein: clampPercent(round(values.protein, 1)),
    carbs: clampPercent(round(values.carbs, 1)),
    fat: clampPercent(round(values.fat, 1)),
  };
  const total = result.protein + result.carbs + result.fat;
  if (total <= 0) {
    return { protein: 0, carbs: 0, fat: 0 };
  }
  const diff = round(100 - total, 1);
  if (diff !== 0) {
    const largest = MACRO_KEYS.reduce((best, key) => (result[key] > result[best] ? key : best));
    result[largest] = clampPercent(round(result[largest] + diff, 1));
  }
  return result;
}

/** Keeps the changed percentage and redistributes the remaining 100 proportionally. */
function rebalancePercentages(
  current: MacroPercentages,
  changed: MacroKey,
  rawValue: number,
): MacroPercentages {
  const value = clampPercent(round(rawValue, 2));
  const remaining = round(100 - value, 2);
  const others = MACRO_KEYS.filter((key) => key !== changed);
  const firstKey = others[0];
  const secondKey = others[1];
  const next: MacroPercentages = { ...current, [changed]: value };
  if (!firstKey || !secondKey) {
    return next;
  }
  const othersTotal = current[firstKey] + current[secondKey];
  let first = othersTotal > 0 ? (current[firstKey] / othersTotal) * remaining : remaining / 2;
  first = Math.max(0, Math.min(remaining, first));
  const firstRounded = round(first, 1);
  next[firstKey] = firstRounded;
  next[secondKey] = Math.max(0, round(remaining - firstRounded, 1));
  return next;
}

type NumericTextRule = {
  requiredMessage?: string;
  invalidMessage: string;
  rangeMessage: string;
  integer?: boolean;
  min?: number;
  max?: number;
  exclusiveMin?: boolean;
};

function numericText(rule: NumericTextRule) {
  return z.string().superRefine((raw, ctx) => {
    const text = normalizeNumberText(raw);
    if (text === "") {
      if (rule.requiredMessage) {
        ctx.addIssue({ code: "custom", message: rule.requiredMessage });
      }
      return;
    }
    const value = Number(text);
    if (!Number.isFinite(value)) {
      ctx.addIssue({ code: "custom", message: rule.invalidMessage });
      return;
    }
    if (rule.integer && !Number.isInteger(value)) {
      ctx.addIssue({ code: "custom", message: rule.rangeMessage });
      return;
    }
    const belowMin =
      rule.min !== undefined && (rule.exclusiveMin ? value <= rule.min : value < rule.min);
    const aboveMax = rule.max !== undefined && value > rule.max;
    if (belowMin || aboveMax) {
      ctx.addIssue({ code: "custom", message: rule.rangeMessage });
    }
  });
}

export const profileFormSchema = z
  .object({
    displayName: z.string().max(80, "Псевдонимът може да е до 80 знака."),
    sex: z
      .string()
      .refine((value): boolean => value === "female" || value === "male", "Избери пол."),
    ageYears: numericText({
      requiredMessage: "Въведи възраст.",
      invalidMessage: "Възрастта трябва да е число.",
      rangeMessage: "Възрастта трябва да е между 14 и 120 години.",
      integer: true,
      min: 14,
      max: 120,
    }),
    heightCm: numericText({
      requiredMessage: "Въведи ръст.",
      invalidMessage: "Ръстът трябва да е число.",
      rangeMessage: "Ръстът трябва да е по-голям от 0 см.",
      min: 0,
      exclusiveMin: true,
    }),
    weightKg: numericText({
      requiredMessage: "Въведи тегло.",
      invalidMessage: "Теглото трябва да е число.",
      rangeMessage: "Теглото трябва да е по-голямо от 0 кг.",
      min: 0,
      exclusiveMin: true,
    }),
    goalType: z
      .string()
      .refine(
        (value): boolean => value === "lose" || value === "maintain" || value === "gain",
        "Избери цел.",
      ),
    weeklyRateKg: numericText({
      requiredMessage: "Въведи седмично темпо.",
      invalidMessage: "Седмичното темпо трябва да е число.",
      rangeMessage: "Седмичното темпо трябва да е между 0 и 1 кг седмично.",
      min: 0,
      max: 1,
    }),
    activityLevel: z
      .string()
      .refine(
        (value) => ACTIVITY_LEVELS.some((level) => level.value === value),
        "Избери ниво на активност.",
      ),
    targetWeightKg: numericText({
      invalidMessage: "Целевото тегло трябва да е число.",
      rangeMessage: "Целевото тегло трябва да е по-голямо от 0 кг.",
      min: 0,
      exclusiveMin: true,
    }),
    waterGoalMl: numericText({
      requiredMessage: "Въведи дневна цел за вода.",
      invalidMessage: "Дневната цел за вода трябва да е число.",
      rangeMessage: "Дневната цел за вода трябва да е положително цяло число в милилитри.",
      integer: true,
      min: 1,
    }),
    calories: numericText({
      requiredMessage: "Въведи калорийна цел.",
      invalidMessage: "Калорийната цел трябва да е число.",
      rangeMessage: "Калорийната цел трябва да е цяло число между 1 и 10 000 kcal.",
      integer: true,
      min: 1,
      max: 10_000,
    }),
    proteinPercent: numericText({
      requiredMessage: "Въведи процент за протеина.",
      invalidMessage: "Процентът трябва да е число.",
      rangeMessage: "Процентът трябва да е между 0 и 100.",
      min: 0,
      max: 100,
    }),
    carbsPercent: numericText({
      requiredMessage: "Въведи процент за въглехидратите.",
      invalidMessage: "Процентът трябва да е число.",
      rangeMessage: "Процентът трябва да е между 0 и 100.",
      min: 0,
      max: 100,
    }),
    fatPercent: numericText({
      requiredMessage: "Въведи процент за мазнините.",
      invalidMessage: "Процентът трябва да е число.",
      rangeMessage: "Процентът трябва да е между 0 и 100.",
      min: 0,
      max: 100,
    }),
    proteinG: numericText({
      requiredMessage: "Въведи грамове протеин.",
      invalidMessage: "Грамовете трябва да са число.",
      rangeMessage: "Грамовете не могат да са отрицателни.",
      min: 0,
    }),
    carbsG: numericText({
      requiredMessage: "Въведи грамове въглехидрати.",
      invalidMessage: "Грамовете трябва да са число.",
      rangeMessage: "Грамовете не могат да са отрицателни.",
      min: 0,
    }),
    fatG: numericText({
      requiredMessage: "Въведи грамове мазнини.",
      invalidMessage: "Грамовете трябва да са число.",
      rangeMessage: "Грамовете не могат да са отрицателни.",
      min: 0,
    }),
  })
  .superRefine((values, ctx) => {
    if (values.goalType === "maintain") {
      const rate = parseTextNumber(values.weeklyRateKg);
      if (rate !== null && rate !== 0) {
        ctx.addIssue({
          path: ["weeklyRateKg"],
          code: "custom",
          message: "При цел „Поддържане“ седмичното темпо е 0 кг.",
        });
      }
    }
    const protein = parseTextNumber(values.proteinPercent);
    const carbs = parseTextNumber(values.carbsPercent);
    const fat = parseTextNumber(values.fatPercent);
    if (protein !== null && carbs !== null && fat !== null) {
      const sum = protein + carbs + fat;
      if (Math.abs(sum - 100) > 1) {
        ctx.addIssue({
          path: ["proteinPercent"],
          code: "custom",
          message: `Сумата на процентите трябва да е около 100% (сега е ${formatInputNumber(sum)}%).`,
        });
      }
    }
  });

export type ProfileFormValues = z.infer<typeof profileFormSchema>;

function defaultPercentages(activeGoal: GoalsRow | null): MacroPercentages {
  if (!activeGoal) {
    return { ...DEFAULT_MACRO_PERCENTAGES };
  }
  const derived = macroPercentagesFromGrams({
    protein_g: activeGoal.protein_g,
    carbs_g: activeGoal.carbs_g,
    fat_g: activeGoal.fat_g,
  });
  if (derived.protein + derived.carbs + derived.fat <= 0) {
    return { ...DEFAULT_MACRO_PERCENTAGES };
  }
  return normalizePercentages(derived);
}

function buildDefaultValues(input: {
  profile: ProfileRow | null;
  activeGoal: GoalsRow | null;
  latestWeight: WeightRow | null;
}): ProfileFormValues {
  const { profile, activeGoal, latestWeight } = input;
  const percentages = defaultPercentages(activeGoal);
  const hasGoal = activeGoal !== null;
  const hasGoalMacros = hasGoal && activeGoal.protein_g + activeGoal.carbs_g + activeGoal.fat_g > 0;

  let weeklyRate = "0.5";
  if (profile?.goal_type === "maintain") {
    weeklyRate = "0";
  } else if (profile?.weekly_rate_kg != null) {
    weeklyRate = String(profile.weekly_rate_kg);
  }

  return {
    displayName: profile?.display_name ?? "",
    sex: profile?.sex ?? "",
    ageYears: profile?.age_years != null ? String(profile.age_years) : "",
    heightCm: profile?.height_cm != null ? String(profile.height_cm) : "",
    weightKg: latestWeight ? String(latestWeight.weight_kg) : "",
    goalType: profile?.goal_type ?? "",
    weeklyRateKg: weeklyRate,
    activityLevel: profile?.activity_level ?? "",
    targetWeightKg: profile?.target_weight_kg != null ? String(profile.target_weight_kg) : "",
    waterGoalMl: profile?.water_goal_ml != null ? String(profile.water_goal_ml) : "2000",
    calories: activeGoal ? String(activeGoal.calories) : "",
    proteinPercent: formatInputNumber(percentages.protein),
    carbsPercent: formatInputNumber(percentages.carbs),
    fatPercent: formatInputNumber(percentages.fat),
    proteinG: hasGoalMacros && activeGoal ? formatInputNumber(activeGoal.protein_g) : "",
    carbsG: hasGoalMacros && activeGoal ? formatInputNumber(activeGoal.carbs_g) : "",
    fatG: hasGoalMacros && activeGoal ? formatInputNumber(activeGoal.fat_g) : "",
  };
}

type Recommendation = {
  bmr: number;
  tdee: number;
  target: number;
  multiplier: number;
  activityLabel: string;
};

function computeRecommendation(values: ProfileFormValues): Recommendation | null {
  const sex: Sex | null = values.sex === "female" || values.sex === "male" ? values.sex : null;
  const age = parseTextNumber(values.ageYears);
  const height = parseTextNumber(values.heightCm);
  const weight = parseTextNumber(values.weightKg);
  const activity = ACTIVITY_LEVELS.find((level) => level.value === values.activityLevel);
  const goalType: GoalType | null =
    values.goalType === "lose" || values.goalType === "maintain" || values.goalType === "gain"
      ? values.goalType
      : null;
  const rate = parseTextNumber(values.weeklyRateKg);

  if (
    !sex ||
    age === null ||
    age < 14 ||
    age > 120 ||
    height === null ||
    height <= 0 ||
    weight === null ||
    weight <= 0 ||
    !activity ||
    !goalType
  ) {
    return null;
  }
  if (goalType !== "maintain" && (rate === null || rate < 0 || rate > 1)) {
    return null;
  }

  const bmr = calculateBmr({ sex, age, heightCm: height, weightKg: weight });
  const tdee = calculateTdee(bmr, activity.value);
  const target = calculateCalorieTarget({
    bmr,
    activityLevel: activity.value,
    goalType,
    weeklyRateKg: goalType === "maintain" ? 0 : (rate ?? 0),
  });
  return {
    bmr: round(bmr, 0),
    tdee: round(tdee, 0),
    target,
    multiplier: activity.multiplier,
    activityLabel: activity.label,
  };
}

export function ProfileForm({
  mode,
  profile = null,
  activeGoal = null,
  latestWeight = null,
  earliestWeight = null,
  onSaved,
  onCancel,
}: ProfileFormProps) {
  const [initialValues] = useState(() => buildDefaultValues({ profile, activeGoal, latestWeight }));
  const [calorieMode, setCalorieMode] = useState<"auto" | "manual">(activeGoal ? "manual" : "auto");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const invalidate = useDbInvalidate();

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: initialValues,
    mode: "onSubmit",
    reValidateMode: "onChange",
  });

  const values = watch();
  const recommendation = computeRecommendation(values);
  const recommendedTarget = recommendation?.target ?? null;

  const syncGramsFromPercentages = useCallback(
    (caloriesRaw: string) => {
      const calories = parseTextNumber(caloriesRaw);
      if (calories === null || calories <= 0) {
        return;
      }
      const current = getValues();
      const protein = parseTextNumber(current.proteinPercent);
      const carbs = parseTextNumber(current.carbsPercent);
      const fat = parseTextNumber(current.fatPercent);
      if (protein === null || carbs === null || fat === null) {
        return;
      }
      const grams = macroGramsFromPercent(calories, { protein, carbs, fat });
      setValue("proteinG", formatInputNumber(grams.protein_g), { shouldDirty: true });
      setValue("carbsG", formatInputNumber(grams.carbs_g), { shouldDirty: true });
      setValue("fatG", formatInputNumber(grams.fat_g), { shouldDirty: true });
    },
    [getValues, setValue],
  );

  useEffect(() => {
    if (calorieMode !== "auto" || recommendedTarget === null) {
      return;
    }
    if (parseTextNumber(getValues("calories")) === recommendedTarget) {
      return;
    }
    const rawTarget = String(recommendedTarget);
    setValue("calories", rawTarget, { shouldDirty: true });
    syncGramsFromPercentages(rawTarget);
  }, [calorieMode, recommendedTarget, getValues, setValue, syncGramsFromPercentages]);

  const handleCaloriesChange = (rawValue: string) => {
    setCalorieMode("manual");
    syncGramsFromPercentages(rawValue);
  };

  const handleUseRecommended = () => {
    if (recommendedTarget === null) {
      return;
    }
    setCalorieMode("auto");
    const rawTarget = String(recommendedTarget);
    setValue("calories", rawTarget, { shouldDirty: true });
    syncGramsFromPercentages(rawTarget);
  };

  const handleGoalTypeChange = (nextValue: string) => {
    const previous = getValues("goalType");
    setValue("goalType", nextValue, { shouldDirty: true });
    if (nextValue === "maintain") {
      setValue("weeklyRateKg", "0", { shouldDirty: true });
    } else if (previous === "maintain") {
      const currentRate = parseTextNumber(getValues("weeklyRateKg"));
      if (currentRate === null || currentRate === 0) {
        setValue("weeklyRateKg", nextValue === "gain" ? "0.25" : "0.5", { shouldDirty: true });
      }
    }
  };

  const handlePercentChange = (macro: MacroKey, rawValue: string) => {
    const parsed = parseTextNumber(rawValue);
    if (parsed === null) {
      return;
    }
    const current = getValues();
    const currentPercentages: MacroPercentages = {
      protein: parseTextNumber(current.proteinPercent) ?? 0,
      carbs: parseTextNumber(current.carbsPercent) ?? 0,
      fat: parseTextNumber(current.fatPercent) ?? 0,
    };
    const rebalanced = rebalancePercentages(currentPercentages, macro, parsed);
    for (const key of MACRO_KEYS) {
      if (key === macro) {
        continue;
      }
      setValue(PERCENT_FIELD[key], formatInputNumber(rebalanced[key]), { shouldDirty: true });
    }
    const calories = parseTextNumber(current.calories);
    if (calories !== null && calories > 0) {
      const grams = macroGramsFromPercent(calories, rebalanced);
      setValue("proteinG", formatInputNumber(grams.protein_g), { shouldDirty: true });
      setValue("carbsG", formatInputNumber(grams.carbs_g), { shouldDirty: true });
      setValue("fatG", formatInputNumber(grams.fat_g), { shouldDirty: true });
    }
  };

  const handleGramChange = (macro: MacroKey, rawValue: string) => {
    const current = getValues();
    const gramsRaw: Record<MacroKey, string> = {
      protein: macro === "protein" ? rawValue : current.proteinG,
      carbs: macro === "carbs" ? rawValue : current.carbsG,
      fat: macro === "fat" ? rawValue : current.fatG,
    };
    const protein = parseTextNumber(gramsRaw.protein);
    const carbs = parseTextNumber(gramsRaw.carbs);
    const fat = parseTextNumber(gramsRaw.fat);
    if (protein === null || carbs === null || fat === null || protein < 0 || carbs < 0 || fat < 0) {
      return;
    }
    const derived = normalizePercentages(
      macroPercentagesFromGrams({ protein_g: protein, carbs_g: carbs, fat_g: fat }),
    );
    setValue("proteinPercent", formatInputNumber(derived.protein), { shouldDirty: true });
    setValue("carbsPercent", formatInputNumber(derived.carbs), { shouldDirty: true });
    setValue("fatPercent", formatInputNumber(derived.fat), { shouldDirty: true });
  };

  const handleResetPercentages = () => {
    setValue("proteinPercent", "25", { shouldDirty: true });
    setValue("carbsPercent", "45", { shouldDirty: true });
    setValue("fatPercent", "30", { shouldDirty: true });
    const calories = parseTextNumber(getValues("calories"));
    if (calories !== null && calories > 0) {
      const grams = macroGramsFromPercent(calories, DEFAULT_MACRO_PERCENTAGES);
      setValue("proteinG", formatInputNumber(grams.protein_g), { shouldDirty: true });
      setValue("carbsG", formatInputNumber(grams.carbs_g), { shouldDirty: true });
      setValue("fatG", formatInputNumber(grams.fat_g), { shouldDirty: true });
    }
  };

  const onSubmit = handleSubmit(async (formValues) => {
    setSaveError(null);
    setSaved(false);
    const now = new Date().toISOString();
    const today = todayIso();

    const sex: Sex = formValues.sex === "female" ? "female" : "male";
    const goalType: GoalType =
      formValues.goalType === "maintain"
        ? "maintain"
        : formValues.goalType === "gain"
          ? "gain"
          : "lose";
    const activityLevel = formValues.activityLevel as ActivityLevel;
    const ageYears = requireNumber(formValues.ageYears);
    const heightCm = requireNumber(formValues.heightCm);
    const weightKg = requireNumber(formValues.weightKg);
    const waterGoalMl = requireNumber(formValues.waterGoalMl);
    const calories = requireNumber(formValues.calories);
    const proteinG = requireNumber(formValues.proteinG);
    const carbsG = requireNumber(formValues.carbsG);
    const fatG = requireNumber(formValues.fatG);
    const weeklyRateKg = goalType === "maintain" ? 0 : requireNumber(formValues.weeklyRateKg);
    const targetWeightKg =
      formValues.targetWeightKg.trim() === "" ? null : requireNumber(formValues.targetWeightKg);
    const displayName = formValues.displayName.trim() === "" ? null : formValues.displayName.trim();

    const statements: BatchStatement[] = [
      {
        sql: PROFILE_UPSERT_SQL,
        params: [
          displayName,
          ageYears,
          sex,
          heightCm,
          activityLevel,
          goalType,
          targetWeightKg,
          weeklyRateKg,
          waterGoalMl,
          now,
          now,
        ],
      },
      {
        sql: WEIGHT_UPSERT_SQL,
        params: [today, weightKg, now, now],
      },
      {
        sql: GOAL_UPSERT_SQL,
        params: [today, calories, proteinG, carbsG, fatG, now],
      },
    ];

    try {
      await dbBatch(statements);
      await invalidate();
      setSaved(true);
      onSaved?.();
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? `Профилът не можа да бъде запазен. ${error.message}`
          : "Профилът не можа да бъде запазен. Опитай отново.",
      );
    }
  });

  const calorieValue = parseTextNumber(values.calories);
  const sexValue: Sex | null = values.sex === "female" || values.sex === "male" ? values.sex : null;
  const calorieWarning =
    sexValue && calorieValue !== null ? lowCalorieWarning(calorieValue, sexValue) : null;

  const percentValues = MACRO_KEYS.map((key) => parseTextNumber(values[PERCENT_FIELD[key]]));
  const percentSum =
    percentValues.every((value) => value !== null) && percentValues.length === 3
      ? (percentValues[0] ?? 0) + (percentValues[1] ?? 0) + (percentValues[2] ?? 0)
      : null;
  const macroErrors = Array.from(
    new Set(
      [
        errors.proteinPercent?.message,
        errors.carbsPercent?.message,
        errors.fatPercent?.message,
        errors.proteinG?.message,
        errors.carbsG?.message,
        errors.fatG?.message,
      ].filter((message): message is string => Boolean(message)),
    ),
  );

  const isMaintain = values.goalType === "maintain";
  const hasWeightHistory = earliestWeight !== null;
  const weightLabel = hasWeightHistory
    ? "Текущо тегло (кг)"
    : mode === "onboarding"
      ? "Начално тегло (кг)"
      : "Текущо тегло (кг)";
  const weightHint = hasWeightHistory
    ? "Записва се в теглото за днес."
    : mode === "onboarding"
      ? "Първото тегло се пази като начално за днес."
      : "Първото записване се пази като начално тегло за днес.";

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8">
      {mode === "onboarding" ? (
        <p className="rounded-2xl bg-canvas/70 p-4 text-sm leading-6 text-ink/60">
          Попълни основните си данни, за да изчислим BMR, дневния разход и препоръчана калорийна
          цел. Можеш да промениш всичко по всяко време от Настройки.
        </p>
      ) : null}

      <section className="space-y-4" aria-labelledby="profile-basics-heading">
        <div>
          <h3 id="profile-basics-heading" className="font-display text-xl font-semibold">
            Основни данни
          </h3>
          <p className="mt-1 text-sm leading-6 text-ink/50">
            Използваме ги за изчисляване на BMR и дневния разход.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Псевдоним (по избор)"
            error={errors.displayName?.message}
            hint="Показва се само на това устройство."
          >
            <Input
              type="text"
              autoComplete="nickname"
              placeholder="Например: Ани"
              {...register("displayName")}
            />
          </Field>
          <Field label="Пол (за формулата)" error={errors.sex?.message}>
            <Select
              value={values.sex}
              onChange={(event) => setValue("sex", event.target.value, { shouldDirty: true })}
            >
              <option value="">Избери…</option>
              <option value="female">Жена</option>
              <option value="male">Мъж</option>
            </Select>
          </Field>
          <Field label="Възраст (години)" error={errors.ageYears?.message}>
            <Input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Например: 30"
              {...register("ageYears")}
            />
          </Field>
          <Field label="Ръст (см)" error={errors.heightCm?.message}>
            <Input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="Например: 170"
              {...register("heightCm")}
            />
          </Field>
          <Field label={weightLabel} error={errors.weightKg?.message} hint={weightHint}>
            <Input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="Например: 70"
              {...register("weightKg")}
            />
          </Field>
          {earliestWeight ? (
            <p className="text-xs leading-5 text-ink/50 sm:self-center">
              Начално тегло: {formatNutrient(earliestWeight.weight_kg, 1)} кг (
              {formatDisplayDate(earliestWeight.date)})
            </p>
          ) : null}
        </div>
      </section>

      <section className="space-y-4" aria-labelledby="profile-goal-heading">
        <div>
          <h3 id="profile-goal-heading" className="font-display text-xl font-semibold">
            Цел и активност
          </h3>
          <p className="mt-1 text-sm leading-6 text-ink/50">
            Целта и темпото определят препоръчаната калорийна цел.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Цел" error={errors.goalType?.message}>
            <Select
              value={values.goalType}
              onChange={(event) => handleGoalTypeChange(event.target.value)}
            >
              <option value="">Избери…</option>
              <option value="lose">Отслабване</option>
              <option value="maintain">Поддържане</option>
              <option value="gain">Качване</option>
            </Select>
          </Field>
          <Field
            label="Седмично темпо (кг)"
            error={errors.weeklyRateKg?.message}
            hint={
              isMaintain
                ? "При поддържане темпото е 0 кг."
                : "Между 0 и 1 кг седмично. 0 означава без промяна."
            }
          >
            <Input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              readOnly={isMaintain}
              className={isMaintain ? "bg-canvas text-ink/60" : undefined}
              {...register("weeklyRateKg")}
            />
          </Field>
          <Field
            label="Ниво на активност"
            error={errors.activityLevel?.message}
            hint="Коефициентът се умножава по BMR."
          >
            <Select
              value={values.activityLevel}
              onChange={(event) =>
                setValue("activityLevel", event.target.value, { shouldDirty: true })
              }
            >
              <option value="">Избери…</option>
              {ACTIVITY_LEVELS.map((level) => (
                <option key={level.value} value={level.value}>
                  {level.label} (×{level.multiplier.toLocaleString("bg-BG")})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Целево тегло (кг, по избор)" error={errors.targetWeightKg?.message}>
            <Input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="Например: 65"
              {...register("targetWeightKg")}
            />
          </Field>
          <Field
            label="Дневна цел за вода (мл)"
            error={errors.waterGoalMl?.message}
            hint="По подразбиране 2000 мл."
          >
            <Input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              {...register("waterGoalMl")}
            />
          </Field>
        </div>
      </section>

      <section className="space-y-4" aria-labelledby="profile-calories-heading">
        <div>
          <h3 id="profile-calories-heading" className="font-display text-xl font-semibold">
            Калории и макроси
          </h3>
          <p className="mt-1 text-sm leading-6 text-ink/50">
            Препоръката е ориентир. Ръчна калорийна цел винаги е възможна.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Stat
            label="BMR"
            value={recommendation ? formatNutrient(recommendation.bmr) : "—"}
            unit={recommendation ? "kcal" : undefined}
            hint="Основен метаболизъм"
          />
          <Stat
            label="TDEE"
            value={recommendation ? formatNutrient(recommendation.tdee) : "—"}
            unit={recommendation ? "kcal" : undefined}
            hint={
              recommendation
                ? `${recommendation.activityLabel} ×${formatNutrient(recommendation.multiplier, 3)}`
                : "Дневен разход"
            }
          />
          <Stat
            label="Препоръчана цел"
            value={recommendation ? formatNutrient(recommendation.target) : "—"}
            unit={recommendation ? "kcal" : undefined}
            hint="Според целта и темпото"
            accent
          />
        </div>

        <div className="space-y-2 rounded-2xl border border-ink/10 bg-canvas/60 p-4 text-sm leading-6 text-ink/65">
          <p>
            <strong className="text-ink">BMR (Mifflin–St Jeor):</strong> 10 × тегло (кг) + 6,25 ×
            ръст (см) − 5 × възраст (г) + 5 за мъже или −161 за жени.
          </p>
          <p>
            <strong className="text-ink">TDEE:</strong> BMR × коефициент на активност (от 1,2 за
            заседнал до 1,9 за много висока активност).
          </p>
          <p>
            <strong className="text-ink">Препоръчана цел:</strong> TDEE − (седмично темпо × 7700 /
            7) при отслабване, TDEE + същото при качване или TDEE при поддържане, закръглено до 10
            kcal.
          </p>
          {recommendation ? (
            <p className="text-xs text-ink/50">
              Твоите числа: BMR {formatNutrient(recommendation.bmr)} kcal → TDEE{" "}
              {formatNutrient(recommendation.tdee)} kcal → препоръчана цел{" "}
              {formatNutrient(recommendation.target)} kcal.
            </p>
          ) : (
            <p className="text-xs text-ink/50">
              Попълни пол, възраст, ръст, тегло, цел, темпо и активност, за да видиш изчислението
              си.
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <Field
            label="Калорийна цел (kcal)"
            error={errors.calories?.message}
            hint="Можеш да въведеш ръчна стойност по всяко време."
          >
            <Input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              {...register("calories", {
                onChange: (event) => handleCaloriesChange(event.target.value),
              })}
            />
          </Field>
          <Button
            type="button"
            variant="secondary"
            onClick={handleUseRecommended}
            disabled={recommendation === null}
            className="w-full sm:w-auto"
          >
            <Calculator className="size-4" aria-hidden="true" />
            {recommendation
              ? `Използвай препоръчаната (${formatNutrient(recommendation.target)} kcal)`
              : "Използвай препоръчаната"}
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-ink/50">
          <Badge tone={calorieMode === "auto" ? "forest" : "neutral"}>
            {calorieMode === "auto" ? "Автоматична цел" : "Ръчна цел"}
          </Badge>
          <span>
            {calorieMode === "auto"
              ? "Препоръчаната цел се обновява при промяна на профила."
              : "Целта остава ръчна, докато не избереш „Използвай препоръчаната“."}
          </span>
        </div>

        {calorieWarning ? <Alert tone="warning">{calorieWarning}</Alert> : null}

        <div className="rounded-2xl border border-ink/10 bg-canvas/60 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold uppercase tracking-[0.12em] text-ink/55">Макроси</h4>
              <p className="mt-1 text-xs leading-5 text-ink/50">
                Протеин 4 kcal/г · Въглехидрати 4 kcal/г · Мазнини 9 kcal/г. Промяна в проценти
                преизчислява грамовете и обратно.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={handleResetPercentages}
              className="px-3"
            >
              25 / 45 / 30
            </Button>
          </div>

          <div className="mt-4 grid grid-cols-[minmax(0,1fr)_4.75rem_4.75rem] items-center gap-2 text-[0.68rem] font-bold uppercase tracking-[0.08em] text-ink/45 sm:grid-cols-[minmax(0,1fr)_6rem_6rem]">
            <span>Макрос</span>
            <span className="text-right">%</span>
            <span className="text-right">Грамове</span>
          </div>
          <div className="mt-2 space-y-2">
            {MACRO_ROWS.map(({ key, label }) => (
              <div
                key={key}
                className="grid grid-cols-[minmax(0,1fr)_4.75rem_4.75rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_6rem]"
              >
                <span className="min-w-0 text-sm font-semibold">{label}</span>
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label={`${label} — процент от калориите`}
                  className="px-2.5 text-right"
                  {...register(PERCENT_FIELD[key], {
                    onChange: (event) => handlePercentChange(key, event.target.value),
                  })}
                />
                <Input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label={`${label} — грамове`}
                  className="px-2.5 text-right"
                  {...register(GRAM_FIELD[key], {
                    onChange: (event) => handleGramChange(key, event.target.value),
                  })}
                />
              </div>
            ))}
          </div>
          <p
            className={
              percentSum !== null && Math.abs(percentSum - 100) > 1
                ? "mt-3 text-xs font-semibold text-coral"
                : "mt-3 text-xs text-ink/50"
            }
          >
            Сума на процентите: {percentSum !== null ? `${formatInputNumber(percentSum)}%` : "—"}
            {percentSum !== null && Math.abs(percentSum - 100) > 1
              ? " — трябва да е около 100%."
              : ""}
          </p>
          {macroErrors.length > 0 ? (
            <p className="mt-2 text-xs font-semibold text-coral">{macroErrors.join(" ")}</p>
          ) : null}
        </div>
      </section>

      <div className="space-y-3">
        {saveError ? <Alert tone="danger">{saveError}</Alert> : null}
        {saved ? <Alert tone="info">Профилът, целите и теглото за днес са запазени.</Alert> : null}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button type="submit" disabled={isSubmitting} className="w-full sm:w-auto">
            <Save className="size-4" aria-hidden="true" />
            {isSubmitting
              ? "Запазвам…"
              : mode === "onboarding"
                ? "Запази и започни"
                : "Запази профила и целите"}
          </Button>
          {onCancel ? (
            <Button
              type="button"
              variant="secondary"
              onClick={onCancel}
              disabled={isSubmitting}
              className="w-full sm:w-auto"
            >
              Отказ
            </Button>
          ) : null}
        </div>
      </div>
    </form>
  );
}
