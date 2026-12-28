import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Alert, AppDialog, Badge, Button, Field, Input, Select } from "../../components/ui";
import { useDbData, useDbInvalidate } from "../../db/hooks";
import type { FoodRow, FoodServingRow } from "../../db/models";
import { formatDisplayDate, todayIso } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";
import { useMealSlots } from "./foodsData";
import { insertDiaryEntry } from "./foodsDb";
import {
  buildFoodDiaryInsert,
  displayNutrientsForGrams,
  errorMessage,
  FOOD_SOURCE_LABEL,
  FOOD_SOURCE_TONE,
  formatSourceDate,
  hasIncompleteNutrition,
  nutritionViewFromFood,
  parseNumberField,
  pickDefaultMealId,
  servingsForGrams,
} from "./foodsLogic";
import { NutritionValues } from "./NutritionDisplay";

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="shrink-0 text-ink/45">{label}:</dt>
      <dd className="min-w-0 break-words font-medium">{value}</dd>
    </div>
  );
}

function isValidIsoDate(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00`).getTime())
  );
}

export function FoodDetailDialog({
  food,
  onClose,
  onAdded,
  onCopyToOwn,
}: {
  food: FoodRow;
  onClose: () => void;
  onAdded?: (message: string) => void;
  onCopyToOwn?: (food: FoodRow) => void;
}) {
  const invalidate = useDbInvalidate();
  const mealSlots = useMealSlots();
  const servingsQuery = useDbData<FoodServingRow>(
    ["foods", "food-servings", food.id],
    "SELECT * FROM food_servings WHERE food_id = ? ORDER BY is_default DESC, sort_order, id",
    [food.id],
  );
  const meals = mealSlots.data ?? [];
  const servings = servingsQuery.data ?? [];

  const [servingId, setServingId] = useState("base");
  const [gramsInput, setGramsInput] = useState("100");
  const [date, setDate] = useState(todayIso());
  const [mealId, setMealId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedServing = servings.find((serving) => String(serving.id) === servingId);
  const servingGrams = selectedServing?.grams ?? 100;
  const effectiveMealId =
    mealId != null && meals.some((meal) => meal.id === mealId)
      ? mealId
      : (pickDefaultMealId(meals) ?? 0);

  const gramsParsed = parseNumberField(gramsInput);
  const gramsValue = gramsParsed.state === "value" ? gramsParsed.value : null;
  const gramsValid = gramsValue != null && gramsValue >= 0.1;
  const gramsError = gramsValid
    ? undefined
    : gramsInput.trim() === ""
      ? "Въведи количество в грамове."
      : gramsParsed.state === "invalid"
        ? "Количеството трябва да е число."
        : "Количеството трябва да е поне 0,1 г.";
  const quantityView =
    gramsValid && gramsValue != null ? displayNutrientsForGrams(food, gramsValue) : null;
  const computedServings =
    gramsValid && gramsValue != null ? servingsForGrams(gramsValue, servingGrams) : null;
  const incomplete = hasIncompleteNutrition(food);
  const dateValid = isValidIsoDate(date);

  function handleServingChange(value: string) {
    setServingId(value);
    const next = servings.find((serving) => String(serving.id) === value);
    setGramsInput(next ? String(next.grams).replace(".", ",") : "100");
    setError(null);
  }

  async function handleAdd() {
    if (gramsValue == null || gramsValue < 0.1) {
      setError("Количеството трябва да е число поне 0,1 г.");
      return;
    }
    if (!dateValid) {
      setError("Избери валидна дата.");
      return;
    }
    if (meals.length === 0) {
      setError("Храненията още не са заредени. Изчакай малко и опитай отново.");
      return;
    }
    if (!meals.some((meal) => meal.id === effectiveMealId)) {
      setError("Избери хранене.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const entry = buildFoodDiaryInsert({
        food,
        date,
        mealId: effectiveMealId,
        servings: servingsForGrams(gramsValue, servingGrams),
        grams: gramsValue,
      });
      await insertDiaryEntry(entry);
      invalidate();
      onAdded?.(`Записът „${food.name}“ е добавен в дневника за ${formatDisplayDate(date)}.`);
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppDialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) {
          onClose();
        }
      }}
      title={food.name}
      description="Хранителни стойности за 100 г и за избраното количество."
      wide
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={FOOD_SOURCE_TONE[food.source]}>{FOOD_SOURCE_LABEL[food.source]}</Badge>
          {incomplete ? <Badge tone="coral">непълен запис</Badge> : null}
        </div>

        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
          {food.brand ? <MetaRow label="Марка" value={food.brand} /> : null}
          {food.barcode ? <MetaRow label="Баркод" value={food.barcode} /> : null}
          {food.category ? <MetaRow label="Категория" value={food.category} /> : null}
          {food.aliases ? <MetaRow label="Алтернативни имена" value={food.aliases} /> : null}
          <MetaRow
            label="Последна промяна/проверка"
            value={formatSourceDate(food.source_updated_at)}
          />
          {food.source === "user" ? (
            <MetaRow label="Локална редакция" value={formatSourceDate(food.updated_at)} />
          ) : null}
          {food.source_license ? <MetaRow label="Лиценз" value={food.source_license} /> : null}
        </dl>

        {incomplete ? (
          <Alert tone="warning">
            <p>Непълен запис: липсващите стойности са показани като „—“ и не се третират като 0.</p>
            {onCopyToOwn ? (
              <div className="mt-3">
                <Button
                  variant="secondary"
                  onClick={() => {
                    onCopyToOwn(food);
                    onClose();
                  }}
                >
                  {food.barcode
                    ? "Допълни с собствена храна с този баркод"
                    : "Допълни със собствена храна"}
                </Button>
              </div>
            ) : null}
          </Alert>
        ) : null}

        <div>
          <h3 className="font-display text-lg font-semibold">За 100 г</h3>
          <NutritionValues values={nutritionViewFromFood(food)} className="mt-2" />
        </div>

        <div className="rounded-2xl border border-ink/10 bg-canvas/60 p-4">
          <h3 className="font-display text-lg font-semibold">Избери количество</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field
              label="Порция"
              hint={
                servingsQuery.isError
                  ? "Порциите не можаха да се заредят; използва се 100 г."
                  : "Ако храната няма порции, използва се 100 г."
              }
            >
              <Select
                value={servingId}
                onChange={(event) => handleServingChange(event.target.value)}
              >
                <option value="base">100 г</option>
                {servings.map((serving) => (
                  <option key={serving.id} value={String(serving.id)}>
                    {serving.label} ({formatNutrient(serving.grams, 1)} г)
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Количество (г)"
              error={gramsError}
              hint={
                gramsValid && computedServings != null
                  ? `1 порция = ${formatNutrient(servingGrams, 1)} г · изчислено: ${formatNutrient(computedServings, 2)} порции`
                  : undefined
              }
            >
              <Input
                inputMode="decimal"
                value={gramsInput}
                onChange={(event) => {
                  setGramsInput(event.target.value);
                  setError(null);
                }}
              />
            </Field>
          </div>
          {quantityView && gramsValue != null ? (
            <div className="mt-3">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                За избраното количество ({formatNutrient(gramsValue, 1)} г)
              </p>
              <NutritionValues values={quantityView} className="mt-2" />
            </div>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Дата"
            hint={dateValid ? `Избрана дата: ${formatDisplayDate(date)}` : "Избери дата."}
          >
            <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
          <Field label="Хранене" hint={mealSlots.isLoading ? "Зареждам храненията…" : undefined}>
            <Select
              value={effectiveMealId === 0 ? "" : String(effectiveMealId)}
              onChange={(event) => setMealId(Number(event.target.value))}
              disabled={meals.length === 0}
            >
              {meals.length === 0 ? (
                <option value="">{mealSlots.isLoading ? "Зареждане…" : "Няма хранения"}</option>
              ) : null}
              {meals.map((meal) => (
                <option key={meal.id} value={meal.id}>
                  {meal.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => void handleAdd()}
            disabled={saving || !gramsValid || meals.length === 0}
          >
            {saving ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}
            Добави в дневник
          </Button>
          <Link
            to="/diary"
            onClick={onClose}
            className="inline-flex min-h-11 items-center rounded-full px-4 py-2 text-sm font-bold text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
          >
            Виж в дневника
          </Link>
        </div>
        <p className="text-xs leading-5 text-ink/45">
          Записва се моментна снимка на стойностите. По-късна редакция на храната няма да промени
          дневника.
        </p>
      </div>
    </AppDialog>
  );
}
