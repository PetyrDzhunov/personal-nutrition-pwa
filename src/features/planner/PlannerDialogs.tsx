import { type FormEvent, useState } from "react";
import { Alert, AppDialog, Button, Field, Input, Select } from "../../components/ui";
import { parseNumberInput } from "../../db/hooks";
import type { MealPlanItemRow, MealSlotRow, RecipeRow, SavedMealRow } from "../../db/models";
import { formatDisplayDate, shiftIsoDate, weekdayLabel } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";
import { isValidIsoDate, type MacroTotals } from "./calculations";

export type ItemFormType = "recipe" | "saved_meal" | "manual";

export type ItemFormValues = {
  date: string;
  mealId: number;
  recipeId: number | null;
  savedMealId: number | null;
  label: string;
  servings: number;
};

const TYPE_LABELS: Record<ItemFormType, string> = {
  recipe: "Рецепта",
  saved_meal: "Запазено ястие",
  manual: "Ръчен запис",
};

function messageFromError(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function itemTypeFromRow(item: MealPlanItemRow): ItemFormType {
  if (item.recipe_id != null) {
    return "recipe";
  }
  if (item.saved_meal_id != null) {
    return "saved_meal";
  }
  return "manual";
}

function initialItemType(
  item: MealPlanItemRow | undefined,
  hasRecipes: boolean,
  hasSavedMeals: boolean,
): ItemFormType {
  if (item) {
    return itemTypeFromRow(item);
  }
  if (hasRecipes) {
    return "recipe";
  }
  if (hasSavedMeals) {
    return "saved_meal";
  }
  return "manual";
}

export function ItemFormDialog({
  mode,
  item,
  defaultDate,
  defaultMealId,
  weekDates,
  mealSlots,
  recipes,
  savedMeals,
  recipeNutrition,
  savedMealNutrition,
  onClose,
  onSubmit,
}: {
  mode: "create" | "edit";
  item?: MealPlanItemRow;
  defaultDate: string;
  defaultMealId?: number;
  weekDates: readonly string[];
  mealSlots: readonly MealSlotRow[];
  recipes: readonly Pick<RecipeRow, "id" | "name">[];
  savedMeals: readonly Pick<SavedMealRow, "id" | "name">[];
  recipeNutrition: ReadonlyMap<number, MacroTotals>;
  savedMealNutrition: ReadonlyMap<number, MacroTotals>;
  onClose: () => void;
  onSubmit: (values: ItemFormValues) => Promise<void>;
}) {
  const [type, setType] = useState<ItemFormType>(() =>
    initialItemType(item, recipes.length > 0, savedMeals.length > 0),
  );
  const [date, setDate] = useState(item?.date ?? defaultDate);
  const [mealId, setMealId] = useState(
    String(item?.meal_id ?? defaultMealId ?? mealSlots[0]?.id ?? ""),
  );
  const [recipeId, setRecipeId] = useState(String(item?.recipe_id ?? recipes[0]?.id ?? ""));
  const [savedMealId, setSavedMealId] = useState(
    String(item?.saved_meal_id ?? savedMeals[0]?.id ?? ""),
  );
  const [label, setLabel] = useState(
    item && item.recipe_id == null && item.saved_meal_id == null ? item.label : "",
  );
  const [servings, setServings] = useState(item ? String(item.servings) : "1");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedRecipe =
    type === "recipe" || (mode === "edit" && item?.recipe_id != null)
      ? recipes.find((recipe) => String(recipe.id) === recipeId)
      : undefined;
  const selectedSavedMeal =
    type === "saved_meal" || (mode === "edit" && item?.saved_meal_id != null)
      ? savedMeals.find((meal) => String(meal.id) === savedMealId)
      : undefined;
  const editName =
    item == null
      ? ""
      : item.recipe_id != null
        ? (recipes.find((recipe) => recipe.id === item.recipe_id)?.name ?? item.label)
        : item.saved_meal_id != null
          ? (savedMeals.find((meal) => meal.id === item.saved_meal_id)?.name ?? item.label)
          : item.label;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsedMealId = Number(mealId);
    if (!mealSlots.some((slot) => slot.id === parsedMealId)) {
      setError("Избери хранене.");
      return;
    }
    if (!isValidIsoDate(date)) {
      setError("Избери валидна дата.");
      return;
    }
    if (mode === "create" && !weekDates.includes(date)) {
      setError("Избери ден от текущата седмица.");
      return;
    }

    let values: ItemFormValues;
    if (type === "manual") {
      const trimmedLabel = label.trim();
      if (trimmedLabel === "") {
        setError("Въведи етикет за ръчния запис.");
        return;
      }
      values = {
        date,
        mealId: parsedMealId,
        recipeId: null,
        savedMealId: null,
        label: trimmedLabel,
        servings: item && item.recipe_id == null && item.saved_meal_id == null ? item.servings : 1,
      };
    } else {
      const parsedServings = parseNumberInput(servings);
      if (parsedServings == null || parsedServings <= 0) {
        setError("Порциите трябва да са положително число.");
        return;
      }
      if (type === "recipe") {
        const chosen =
          mode === "edit" && item?.recipe_id != null
            ? { id: item.recipe_id, name: selectedRecipe?.name ?? item.label }
            : recipes.find((recipe) => String(recipe.id) === recipeId);
        if (!chosen) {
          setError("Избери рецепта.");
          return;
        }
        values = {
          date,
          mealId: parsedMealId,
          recipeId: chosen.id,
          savedMealId: null,
          label: chosen.name,
          servings: parsedServings,
        };
      } else {
        const chosen =
          mode === "edit" && item?.saved_meal_id != null
            ? { id: item.saved_meal_id, name: selectedSavedMeal?.name ?? item.label }
            : savedMeals.find((meal) => String(meal.id) === savedMealId);
        if (!chosen) {
          setError("Избери запазено ястие.");
          return;
        }
        values = {
          date,
          mealId: parsedMealId,
          recipeId: null,
          savedMealId: chosen.id,
          label: chosen.name,
          servings: parsedServings,
        };
      }
    }

    setBusy(true);
    try {
      await onSubmit(values);
    } catch (submitError) {
      setError(messageFromError(submitError, "Не успяхме да запазим елемента. Опитай отново."));
      setBusy(false);
    }
  }

  return (
    <AppDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose();
        }
      }}
      title={mode === "create" ? "Добави елемент в плана" : "Редакция на елемент"}
      description={
        mode === "create"
          ? "Избери ден, хранене и какво да сложим в плана."
          : "Промени датата, храненето, порциите или етикета."
      }
      wide
    >
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}

        {mode === "create" ? (
          <Field label="Тип">
            <Select
              value={type}
              onChange={(event) => {
                const next = event.target.value as ItemFormType;
                setType(next);
                if (next === "recipe" && recipeId === "" && recipes[0]) {
                  setRecipeId(String(recipes[0].id));
                }
                if (next === "saved_meal" && savedMealId === "" && savedMeals[0]) {
                  setSavedMealId(String(savedMeals[0].id));
                }
              }}
            >
              <option value="recipe">{TYPE_LABELS.recipe}</option>
              <option value="saved_meal">{TYPE_LABELS.saved_meal}</option>
              <option value="manual">{TYPE_LABELS.manual}</option>
            </Select>
          </Field>
        ) : (
          <div className="rounded-2xl border border-ink/10 bg-white/50 p-3 text-sm">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/50">Тип</p>
            <p className="mt-1 font-semibold">
              {TYPE_LABELS[type]} · {editName}
            </p>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {mode === "create" ? (
            <Field label="Ден">
              <Select value={date} onChange={(event) => setDate(event.target.value)}>
                {weekDates.map((weekDate) => (
                  <option key={weekDate} value={weekDate}>
                    {weekdayLabel(weekDate)} · {formatDisplayDate(weekDate)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field
              label="Дата"
              hint={`Избрана дата: ${isValidIsoDate(date) ? formatDisplayDate(date) : "невалидна"}. Може и извън текущата седмица — елементът ще се премести в плана на новата седмица.`}
            >
              <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
            </Field>
          )}
          <Field label="Хранене">
            <Select value={mealId} onChange={(event) => setMealId(event.target.value)}>
              {mealSlots.map((slot) => (
                <option key={slot.id} value={String(slot.id)}>
                  {slot.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {type === "recipe" ? (
          mode === "create" ? (
            <Field
              label="Рецепта"
              hint={
                recipes.length === 0
                  ? "Няма лични рецепти. Създай рецепта, за да можеш да я планираш."
                  : undefined
              }
            >
              <Select
                value={recipeId}
                onChange={(event) => setRecipeId(event.target.value)}
                disabled={recipes.length === 0}
              >
                {recipes.length === 0 ? <option value="">Няма лични рецепти</option> : null}
                {recipes.map((recipe) => (
                  <option key={recipe.id} value={String(recipe.id)}>
                    {recipe.name} — {formatNutrient(recipeNutrition.get(recipe.id)?.kcal ?? 0, 0)}{" "}
                    kcal/порция
                  </option>
                ))}
              </Select>
            </Field>
          ) : null
        ) : null}

        {type === "saved_meal" ? (
          mode === "create" ? (
            <Field
              label="Запазено ястие"
              hint={
                savedMeals.length === 0
                  ? "Няма запазени ястия. Създай ястие, за да можеш да го планираш."
                  : undefined
              }
            >
              <Select
                value={savedMealId}
                onChange={(event) => setSavedMealId(event.target.value)}
                disabled={savedMeals.length === 0}
              >
                {savedMeals.length === 0 ? <option value="">Няма запазени ястия</option> : null}
                {savedMeals.map((meal) => (
                  <option key={meal.id} value={String(meal.id)}>
                    {meal.name} — {formatNutrient(savedMealNutrition.get(meal.id)?.kcal ?? 0, 0)}{" "}
                    kcal/ястие
                  </option>
                ))}
              </Select>
            </Field>
          ) : null
        ) : null}

        {type === "manual" ? (
          <>
            <Field label="Етикет">
              <Input
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="напр. Кафе с мляко"
                maxLength={120}
                autoComplete="off"
              />
            </Field>
            <Alert tone="info">
              Ръчният запис е само етикет — не добавя калории и макроси към дневните сборове, защото
              схемата не пази макроси за елементите на плана. За хранителни стойности избери рецепта
              или запазено ястие.
            </Alert>
          </>
        ) : (
          <Field
            label="Порции"
            hint="Брой порции на елемента (може и дробно, напр. 0,5). Хранителните стойности се умножават по този брой."
          >
            <Input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.25"
              value={servings}
              onChange={(event) => setServings(event.target.value)}
            />
          </Field>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Отказ
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Запазване…" : mode === "create" ? "Добави" : "Запази"}
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}

export function ConfirmDialog({
  title = "Премахване от плана",
  description,
  confirmLabel = "Премахни",
  busyLabel = "Премахване…",
  onClose,
  onConfirm,
}: {
  title?: string;
  description: string;
  confirmLabel?: string;
  busyLabel?: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    setError(null);
    setBusy(true);
    try {
      await onConfirm();
    } catch (confirmError) {
      setError(messageFromError(confirmError, "Не успяхме да извършим действието. Опитай отново."));
      setBusy(false);
    }
  }

  return (
    <AppDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose();
        }
      }}
      title={title}
      description={description}
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <p className="mt-3 text-sm leading-6 text-ink/55">
        Това действие не изтрива рецептата или запазеното ястие — премахва само елемента от плана.
      </p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Отказ
        </Button>
        <Button variant="danger" onClick={() => void handleConfirm()} disabled={busy}>
          {busy ? busyLabel : confirmLabel}
        </Button>
      </div>
    </AppDialog>
  );
}

export function CopyDayDialog({
  sourceDate,
  itemCount,
  onClose,
  onSubmit,
}: {
  sourceDate: string;
  itemCount: number;
  onClose: () => void;
  onSubmit: (targetDate: string) => Promise<void>;
}) {
  const [targetDate, setTargetDate] = useState(() => shiftIsoDate(sourceDate, 1));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hasItems = itemCount > 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!hasItems) {
      setError("Няма елементи за копиране в този ден.");
      return;
    }
    if (!isValidIsoDate(targetDate)) {
      setError("Избери валидна целева дата.");
      return;
    }
    if (targetDate === sourceDate) {
      setError("Избери дата, различна от изходния ден.");
      return;
    }
    setBusy(true);
    try {
      await onSubmit(targetDate);
    } catch (submitError) {
      setError(messageFromError(submitError, "Не успяхме да копираме деня. Опитай отново."));
      setBusy(false);
    }
  }

  return (
    <AppDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose();
        }
      }}
      title="Копирай деня"
      description="Копира всички елементи от изходния ден в избраната дата."
    >
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="rounded-2xl border border-ink/10 bg-white/50 p-3.5 text-sm leading-6">
          <p>
            <span className="font-semibold">{formatDisplayDate(sourceDate)}</span> ·{" "}
            {itemCount === 1 ? "1 елемент" : `${itemCount} елемента`}
          </p>
          <p className="mt-1 text-xs leading-5 text-ink/50">
            Копират се всички хранения, рецепти, запазени ястия, етикети и порции. Ако за целевата
            седмица няма план, ще бъде създаден.
          </p>
        </div>
        {!hasItems ? <Alert tone="warning">Няма елементи за копиране в този ден.</Alert> : null}
        <Field
          label="Целева дата"
          hint={`Ще копира в ${isValidIsoDate(targetDate) ? formatDisplayDate(targetDate) : "—"}. Може и в друга седмица.`}
        >
          <Input
            type="date"
            value={targetDate}
            onChange={(event) => setTargetDate(event.target.value)}
          />
        </Field>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Отказ
          </Button>
          <Button type="submit" disabled={busy || !hasItems}>
            {busy ? "Копиране…" : "Копирай деня"}
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}

export function SwapDialog({
  itemName,
  currentDate,
  currentMealName,
  candidates,
  onClose,
  onSubmit,
}: {
  itemName: string;
  currentDate: string;
  currentMealName: string;
  candidates: readonly { item: MealPlanItemRow; label: string }[];
  onClose: () => void;
  onSubmit: (other: MealPlanItemRow) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<number | null>(candidates[0]?.item.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const selected = candidates.find((candidate) => candidate.item.id === selectedId);
    if (!selected) {
      setError("Избери елемент за размяна.");
      return;
    }
    setBusy(true);
    try {
      await onSubmit(selected.item);
    } catch (submitError) {
      setError(messageFromError(submitError, "Не успяхме да разменим елементите. Опитай отново."));
      setBusy(false);
    }
  }

  return (
    <AppDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose();
        }
      }}
      title="Размени позиции"
      description="Двата елемента ще разменят дата, хранене и подредба (sort_order)."
    >
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="rounded-2xl border border-ink/10 bg-white/50 p-3.5 text-sm leading-6">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/50">
            Текуща позиция
          </p>
          <p className="mt-1 font-semibold">{itemName}</p>
          <p className="text-xs text-ink/55">
            {formatDisplayDate(currentDate)} · {currentMealName}
          </p>
        </div>

        <fieldset>
          <legend className="mb-1.5 block text-xs font-bold uppercase tracking-[0.12em] text-ink/55">
            Размени с…
          </legend>
          {candidates.length === 0 ? (
            <Alert tone="info">Няма други елементи в този план, с които да размениш.</Alert>
          ) : (
            <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {candidates.map((candidate) => (
                <label
                  key={candidate.item.id}
                  className="flex min-h-11 cursor-pointer items-start gap-3 rounded-2xl border border-ink/10 bg-white/50 p-3 text-sm transition has-[:checked]:border-forest/40 has-[:checked]:bg-forest/5"
                >
                  <input
                    type="radio"
                    name="swap-target"
                    value={candidate.item.id}
                    checked={selectedId === candidate.item.id}
                    onChange={() => setSelectedId(candidate.item.id)}
                    className="mt-1 size-4 shrink-0 accent-[color:var(--color-forest)]"
                  />
                  <span className="min-w-0 leading-5">{candidate.label}</span>
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Отказ
          </Button>
          <Button type="submit" disabled={busy || candidates.length === 0}>
            {busy ? "Разменяне…" : "Размени"}
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}

export function SuggestionDialog({
  date,
  suggestion,
  mealSlots,
  remainingKcal,
  onClose,
  onSubmit,
}: {
  date: string;
  suggestion: { recipeId: number; name: string; kcal: number };
  mealSlots: readonly MealSlotRow[];
  remainingKcal: number | null;
  onClose: () => void;
  onSubmit: (values: {
    date: string;
    mealId: number;
    recipeId: number;
    label: string;
    servings: number;
  }) => Promise<void>;
}) {
  const [mealId, setMealId] = useState(String(mealSlots[0]?.id ?? ""));
  const [servings, setServings] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parsedServings = parseNumberInput(servings);
  const previewKcal =
    parsedServings != null && parsedServings > 0 ? suggestion.kcal * parsedServings : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const parsedMealId = Number(mealId);
    if (!mealSlots.some((slot) => slot.id === parsedMealId)) {
      setError("Избери хранене.");
      return;
    }
    const parsed = parseNumberInput(servings);
    if (parsed == null || parsed <= 0) {
      setError("Порциите трябва да са положително число.");
      return;
    }
    setBusy(true);
    try {
      await onSubmit({
        date,
        mealId: parsedMealId,
        recipeId: suggestion.recipeId,
        label: suggestion.name,
        servings: parsed,
      });
    } catch (submitError) {
      setError(
        messageFromError(submitError, "Не успяхме да добавим предложението. Опитай отново."),
      );
      setBusy(false);
    }
  }

  return (
    <AppDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose();
        }
      }}
      title="Добави предложение"
      description="Избери хранене и брой порции за рецептата."
    >
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="rounded-2xl border border-ink/10 bg-white/50 p-3.5 text-sm leading-6">
          <p className="font-semibold">{suggestion.name}</p>
          <p className="text-xs text-ink/55">
            {formatNutrient(suggestion.kcal, 0)} kcal за порция · {formatDisplayDate(date)}
          </p>
          {remainingKcal != null ? (
            <p className="mt-2 text-xs leading-5 text-ink/55">
              Остават {formatNutrient(Math.max(0, remainingKcal), 0)} kcal преди добавянето.
              {previewKcal != null ? (
                <>
                  {" "}
                  След добавянето:{" "}
                  <span
                    className={
                      remainingKcal - previewKcal < 0
                        ? "font-semibold text-coral"
                        : "font-semibold text-forest"
                    }
                  >
                    {remainingKcal - previewKcal < 0
                      ? `над целта с ${formatNutrient(Math.abs(remainingKcal - previewKcal), 0)} kcal`
                      : `остават ${formatNutrient(remainingKcal - previewKcal, 0)} kcal`}
                  </span>
                  .
                </>
              ) : null}
            </p>
          ) : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Хранене">
            <Select value={mealId} onChange={(event) => setMealId(event.target.value)}>
              {mealSlots.map((slot) => (
                <option key={slot.id} value={String(slot.id)}>
                  {slot.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Порции">
            <Input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.25"
              value={servings}
              onChange={(event) => setServings(event.target.value)}
            />
          </Field>
        </div>
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Отказ
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Добавяне…" : "Добави"}
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}
