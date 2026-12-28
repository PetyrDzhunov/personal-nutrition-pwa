import { cn } from "../../lib/cn";
import { formatNutrient } from "../../lib/nutrition";
import type { NutritionView } from "./foodsLogic";

const NUTRIENT_ITEMS: Array<{
  key: keyof NutritionView;
  label: string;
  unit: string;
  decimals: number;
}> = [
  { key: "kcal", label: "Енергия", unit: "kcal", decimals: 0 },
  { key: "protein_g", label: "Протеин", unit: "г", decimals: 1 },
  { key: "carbs_g", label: "Въглехидрати", unit: "г", decimals: 1 },
  { key: "fat_g", label: "Мазнини", unit: "г", decimals: 1 },
  { key: "fiber_g", label: "Фибри", unit: "г", decimals: 1 },
  { key: "sugars_g", label: "Захари", unit: "г", decimals: 1 },
  { key: "sodium_mg", label: "Натрий", unit: "мг", decimals: 0 },
];

export function nutritionValueText(
  value: number | null | undefined,
  decimals: number,
  unit: string,
): string {
  const formatted = formatNutrient(value, decimals);
  return formatted === "—" ? "—" : `${formatted} ${unit}`;
}

export function NutritionValues({
  values,
  className,
}: {
  values: NutritionView;
  className?: string;
}) {
  return (
    <dl className={cn("grid grid-cols-2 gap-2 sm:grid-cols-4", className)}>
      {NUTRIENT_ITEMS.map((item) => (
        <div key={item.key} className="rounded-2xl border border-ink/10 bg-white/60 px-3 py-2">
          <dt className="break-words text-[0.65rem] font-bold uppercase tracking-[0.1em] text-ink/45">
            {item.label}
          </dt>
          <dd className="mt-0.5 break-words text-sm font-semibold text-ink">
            {nutritionValueText(values[item.key], item.decimals, item.unit)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function NutritionLine({
  values,
  className,
}: {
  values: NutritionView;
  className?: string;
}) {
  return (
    <dl className={cn("flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink/60", className)}>
      {NUTRIENT_ITEMS.map((item) => (
        <div key={item.key} className="inline-flex items-baseline gap-1 whitespace-nowrap">
          <dt>{item.label}:</dt>
          <dd className="font-semibold text-ink">
            {nutritionValueText(values[item.key], item.decimals, item.unit)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
