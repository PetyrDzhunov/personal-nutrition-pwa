import { LoaderCircle, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Alert, AppDialog, Button, Field, Input, Select } from "../../components/ui";
import { useDbInvalidate } from "../../db/hooks";
import type { FoodRow, RecipeRow, SavedMealItemRow, SavedMealRow } from "../../db/models";
import { formatNutrient } from "../../lib/nutrition";
import { FoodPicker } from "./FoodPicker";
import { useFoodsByIds } from "./foodsData";
import { saveSavedMeal } from "./foodsDb";
import {
  emptySavedMealDraft,
  emptySavedMealItemDraft,
  errorMessage,
  initialSavedMealDraft,
  nutritionViewFromMacroValues,
  type RecipeLookup,
  type SavedMealDraft,
  type SavedMealErrors,
  type SavedMealItemDraft,
  validateSavedMealDraft,
} from "./foodsLogic";
import { NutritionValues } from "./NutritionDisplay";

function SavedMealForm({
  meal,
  initialDraft,
  recipes,
  recipeLookup,
  onClose,
  onSaved,
}: {
  meal: SavedMealRow | null;
  initialDraft: SavedMealDraft;
  recipes: RecipeRow[];
  recipeLookup: RecipeLookup;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const invalidate = useDbInvalidate();
  const [draft, setDraft] = useState<SavedMealDraft>(initialDraft);
  const [attempted, setAttempted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const validation = validateSavedMealDraft(draft, recipeLookup);
  const showErrors: SavedMealErrors | null = attempted ? validation.errors : null;
  const previews = validation.previews;

  function updateName(name: string) {
    setDraft((previous) => ({ ...previous, name }));
    setSubmitError(null);
  }

  function updateItem(key: string, patch: Partial<SavedMealItemDraft>) {
    setDraft((previous) => ({
      ...previous,
      items: previous.items.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    }));
    setSubmitError(null);
  }

  function addItem(mode: "food" | "recipe") {
    setDraft((previous) => ({
      ...previous,
      items: [...previous.items, emptySavedMealItemDraft(mode)],
    }));
  }

  function removeItem(key: string) {
    setDraft((previous) => ({
      ...previous,
      items: previous.items.filter((item) => item.key !== key),
    }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (!validation.values) {
      setSubmitError("Провери отбелязаните полета.");
      return;
    }
    setSubmitError(null);
    setSaving(true);
    try {
      await saveSavedMeal({ savedMealId: meal?.id ?? null, values: validation.values });
      invalidate();
      onSaved(
        meal
          ? `Ястието „${validation.values.name}“ е обновено.`
          : `Ястието „${validation.values.name}“ е създадено.`,
      );
      onClose();
    } catch (cause) {
      setSubmitError(errorMessage(cause));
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
      title={meal ? "Редакция на ястие" : "Ново ястие"}
      description={
        meal
          ? "Промените не засягат вече записаните стойности в дневника."
          : "Ястието е комбинация от храни и рецепти. Записва се с едно действие в дневника."
      }
      wide
    >
      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
        <Field label="Име на ястието *" error={showErrors?.name}>
          <Input
            value={draft.name}
            onChange={(event) => updateName(event.target.value)}
            placeholder="Например Закуска в офиса"
          />
        </Field>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-xl font-semibold">Елементи</h3>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => addItem("food")}>
                <Plus className="size-4" aria-hidden="true" />
                Добави храна
              </Button>
              <Button variant="secondary" onClick={() => addItem("recipe")}>
                <Plus className="size-4" aria-hidden="true" />
                Добави рецепта
              </Button>
            </div>
          </div>
          {showErrors?.items ? (
            <p className="mt-2 text-xs font-semibold text-coral">{showErrors.items}</p>
          ) : null}

          {draft.items.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-dashed border-ink/15 bg-canvas/60 p-4 text-sm text-ink/50">
              Още няма елементи. Добави храна (в грамове) или рецепта (в брой порции).
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {draft.items.map((item, index) => {
                const preview = previews[item.key];
                const rowError = showErrors?.rows[item.key];
                const modeLabel =
                  item.mode === "food"
                    ? "Храна"
                    : item.mode === "recipe"
                      ? "Рецепта"
                      : "Запазени стойности";
                return (
                  <li key={item.key} className="rounded-2xl border border-ink/10 bg-canvas/60 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-ink/65">
                        Елемент {index + 1} · {modeLabel}
                      </h4>
                      <Button
                        variant="ghost"
                        onClick={() => removeItem(item.key)}
                        aria-label={`Премахни елемент ${index + 1}`}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        Премахни
                      </Button>
                    </div>

                    {item.mode === "snapshot" ? (
                      <div className="mt-2 space-y-2">
                        <p className="text-sm text-ink/65">
                          <span className="font-semibold text-ink">
                            {item.snapshot?.label ?? "Неизвестен елемент"}
                          </span>{" "}
                          — храната или рецептата вече не съществува в базата. Елементът остава със
                          запазените стойности; можеш само да го премахнеш.
                        </p>
                        {preview?.nutrients ? (
                          <NutritionValues
                            values={nutritionViewFromMacroValues(preview.nutrients)}
                          />
                        ) : null}
                      </div>
                    ) : item.mode === "food" ? (
                      <div className="mt-2 grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
                        <FoodPicker
                          value={item.food}
                          onChange={(food) =>
                            updateItem(item.key, {
                              foodId: food?.id ?? null,
                              food,
                            })
                          }
                          label={`Храна за елемент ${index + 1}`}
                        />
                        <Field label="Количество (г)">
                          <Input
                            inputMode="decimal"
                            value={item.quantity}
                            onChange={(event) =>
                              updateItem(item.key, { quantity: event.target.value })
                            }
                          />
                        </Field>
                      </div>
                    ) : (
                      <div className="mt-2 grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
                        <Field label={`Рецепта за елемент ${index + 1}`}>
                          <Select
                            value={item.recipeId == null ? "" : String(item.recipeId)}
                            onChange={(event) =>
                              updateItem(item.key, {
                                recipeId:
                                  event.target.value === "" ? null : Number(event.target.value),
                              })
                            }
                          >
                            <option value="">Избери рецепта</option>
                            {recipes.map((recipe) => (
                              <option key={recipe.id} value={recipe.id}>
                                {recipe.name}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field label="Брой порции">
                          <Input
                            inputMode="decimal"
                            value={item.quantity}
                            onChange={(event) =>
                              updateItem(item.key, { quantity: event.target.value })
                            }
                          />
                        </Field>
                      </div>
                    )}

                    {item.mode !== "snapshot" && preview?.nutrients ? (
                      <p className="mt-2 text-xs leading-5 text-ink/55">
                        {preview.grams != null
                          ? `${formatNutrient(preview.grams, 1)} г`
                          : `${formatNutrient(preview.servings, 2)} порц.`}
                        :{" "}
                        <span className="font-semibold text-ink">
                          {formatNutrient(preview.nutrients.kcal, 0)} kcal
                        </span>{" "}
                        · Протеин {formatNutrient(preview.nutrients.protein_g, 1)} г · Въглехидрати{" "}
                        {formatNutrient(preview.nutrients.carbs_g, 1)} г · Мазнини{" "}
                        {formatNutrient(preview.nutrients.fat_g, 1)} г · Фибри{" "}
                        {formatNutrient(preview.nutrients.fiber_g, 1)} г
                      </p>
                    ) : null}
                    {rowError ? (
                      <p className="mt-1 text-xs font-semibold text-coral">{rowError}</p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-ink/10 bg-canvas/60 p-4">
          <h3 className="font-display text-xl font-semibold">Общо за ястието</h3>
          {validation.values ? (
            <NutritionValues
              values={nutritionViewFromMacroValues(validation.values.total)}
              className="mt-3"
            />
          ) : (
            <p className="mt-2 text-sm text-ink/50">
              Попълни име и поне един валиден елемент, за да видиш обобщението.
            </p>
          )}
        </div>

        {submitError ? <Alert tone="danger">{submitError}</Alert> : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={saving}>
            {saving ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}
            {meal ? "Запази промените" : "Създай ястие"}
          </Button>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Отказ
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}

export function SavedMealFormDialog({
  meal,
  items,
  recipes,
  recipeLookup,
  onClose,
  onSaved,
}: {
  meal: SavedMealRow | null;
  items: SavedMealItemRow[];
  recipes: RecipeRow[];
  recipeLookup: RecipeLookup;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const foodIds = items.map((item) => item.food_id).filter((id): id is number => id != null);
  const foodsQuery = useFoodsByIds(foodIds, meal != null);

  if (meal != null && foodsQuery.isLoading) {
    return (
      <AppDialog
        open
        onOpenChange={(open) => {
          if (!open) {
            onClose();
          }
        }}
        title="Редакция на ястие"
        wide
      >
        <Alert tone="info">
          <span className="inline-flex items-center gap-2">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            Зареждам елементите…
          </span>
        </Alert>
      </AppDialog>
    );
  }

  if (meal != null && foodsQuery.isError) {
    return (
      <AppDialog
        open
        onOpenChange={(open) => {
          if (!open) {
            onClose();
          }
        }}
        title="Редакция на ястие"
        wide
      >
        <div className="space-y-3">
          <Alert tone="danger">
            Елементите не можаха да се заредят. {errorMessage(foodsQuery.error)}
          </Alert>
          <Button variant="secondary" onClick={onClose}>
            Затвори
          </Button>
        </div>
      </AppDialog>
    );
  }

  const foodsById = new Map<number, FoodRow>(
    (foodsQuery.data ?? []).map((food) => [food.id, food]),
  );
  const initialDraft = meal
    ? initialSavedMealDraft(meal, items, foodsById, recipeLookup)
    : emptySavedMealDraft();

  return (
    <SavedMealForm
      key={meal ? `edit-${meal.id}` : "create"}
      meal={meal}
      initialDraft={initialDraft}
      recipes={recipes}
      recipeLookup={recipeLookup}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}
