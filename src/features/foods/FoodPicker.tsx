import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Badge, Button, Field, Input } from "../../components/ui";
import type { FoodRow } from "../../db/models";
import { searchFoods } from "../../lib/foodSearch";
import { formatNutrient } from "../../lib/nutrition";
import {
  FOOD_SOURCE_LABEL,
  FOOD_SOURCE_TONE,
  foodDisplayLabel,
  hasIncompleteNutrition,
} from "./foodsLogic";
import { useDebouncedValue } from "./useDebouncedValue";

export function FoodPicker({
  value,
  onChange,
  label = "Храна от каталога",
  hint,
}: {
  value: FoodRow | null;
  onChange: (food: FoodRow | null) => void;
  label?: string;
  hint?: string;
}) {
  const [searching, setSearching] = useState(value == null);
  const [term, setTerm] = useState("");
  const debouncedTerm = useDebouncedValue(term, 250);
  const resultsQuery = useQuery({
    queryKey: ["foods", "picker", debouncedTerm],
    queryFn: () => searchFoods(debouncedTerm, { limit: 6 }),
    enabled: searching,
  });
  const results = resultsQuery.data ?? [];

  if (!searching && value) {
    return (
      <div>
        <span className="mb-1.5 block text-xs font-bold uppercase tracking-[0.12em] text-ink/55">
          {label}
        </span>
        <div className="rounded-2xl border border-forest/25 bg-forest/5 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="break-words text-sm font-semibold">{foodDisplayLabel(value)}</p>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink/55">
                <Badge tone={FOOD_SOURCE_TONE[value.source]}>
                  {FOOD_SOURCE_LABEL[value.source]}
                </Badge>
                <span>{formatNutrient(value.kcal_100g, 0)} kcal / 100 г</span>
                {hasIncompleteNutrition(value) ? <Badge tone="coral">непълен запис</Badge> : null}
              </p>
            </div>
            <Button
              variant="secondary"
              className="px-3 py-1.5 text-xs"
              onClick={() => {
                onChange(null);
                setSearching(true);
                setTerm("");
              }}
            >
              Смени
            </Button>
          </div>
        </div>
        {hint ? <span className="mt-1 block text-xs leading-5 text-ink/45">{hint}</span> : null}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Field label={label} hint={hint}>
        <Input
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Търси по име, марка или баркод…"
        />
      </Field>
      <div className="rounded-2xl border border-ink/10 bg-white/60 p-2">
        {resultsQuery.isLoading ? (
          <p className="px-2 py-1.5 text-xs text-ink/55">Търся в локалния каталог…</p>
        ) : resultsQuery.isError ? (
          <p className="px-2 py-1.5 text-xs font-semibold text-coral">
            Търсенето не успя. Опитай отново.
          </p>
        ) : results.length === 0 ? (
          <p className="px-2 py-1.5 text-xs leading-5 text-ink/55">
            {debouncedTerm.trim() === ""
              ? "Каталогът е празен или още се зарежда. Можеш да въведеш съставката ръчно."
              : "Няма намерени храни. Пробвай друг термин или въведи съставката ръчно."}
          </p>
        ) : (
          <ul className="space-y-1">
            {results.map((food) => (
              <li key={food.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(food);
                    setSearching(false);
                    setTerm("");
                  }}
                  className="flex min-h-11 w-full flex-col rounded-xl px-2 py-1.5 text-left text-sm transition hover:bg-forest/5 focus-visible:outline-2 focus-visible:outline-coral"
                >
                  <span className="font-semibold">{foodDisplayLabel(food)}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink/55">
                    <Badge tone={FOOD_SOURCE_TONE[food.source]}>
                      {FOOD_SOURCE_LABEL[food.source]}
                    </Badge>
                    <span>{formatNutrient(food.kcal_100g, 0)} kcal / 100 г</span>
                    {food.barcode ? <span>· {food.barcode}</span> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
