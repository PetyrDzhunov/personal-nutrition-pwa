import { LoaderCircle, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Alert, AppDialog, Button, Field, Input, Textarea } from "../../components/ui";
import { useDbInvalidate } from "../../db/hooks";
import type { FoodRow, RecipeIngredientRow, RecipeRow } from "../../db/models";
import { formatNutrient } from "../../lib/nutrition";
import { FoodPicker } from "./FoodPicker";
import { useFoodsByIds } from "./foodsData";
import { saveRecipe } from "./foodsDb";
import {
  emptyIngredientDraft,
  errorMessage,
  foodDisplayLabel,
  ingredientToManual,
  initialRecipeDraft,
  numberInputValue,
  nutritionViewFromMacroValues,
  type RecipeDraft,
  type RecipeErrors,
  type RecipeIngredientDraft,
  validateRecipeDraft,
} from "./foodsLogic";
import { NutritionValues } from "./NutritionDisplay";

function RecipeForm({
  recipe,
  initialDraft,
  onClose,
  onSaved,
}: {
  recipe: RecipeRow | null;
  initialDraft: RecipeDraft;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const invalidate = useDbInvalidate();
  const [draft, setDraft] = useState<RecipeDraft>(initialDraft);
  const [attempted, setAttempted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const validation = validateRecipeDraft(draft);
  const showErrors: RecipeErrors | null = attempted ? validation.errors : null;
  const previews = validation.previews;

  function update(patch: Partial<RecipeDraft>) {
    setDraft((previous) => ({ ...previous, ...patch }));
    setSubmitError(null);
  }

  function updateIngredient(key: string, patch: Partial<RecipeIngredientDraft>) {
    setDraft((previous) => ({
      ...previous,
      ingredients: previous.ingredients.map((row) =>
        row.key === key ? { ...row, ...patch } : row,
      ),
    }));
    setSubmitError(null);
  }

  function addIngredient() {
    setDraft((previous) => ({
      ...previous,
      ingredients: [...previous.ingredients, emptyIngredientDraft()],
    }));
  }

  function removeIngredient(key: string) {
    setDraft((previous) => ({
      ...previous,
      ingredients: previous.ingredients.filter((row) => row.key !== key),
    }));
  }

  function changeMode(row: RecipeIngredientDraft, mode: "catalog" | "manual") {
    if (row.mode === mode) {
      return;
    }
    if (mode === "manual") {
      updateIngredient(row.key, ingredientToManual(row));
    } else {
      updateIngredient(row.key, { mode: "catalog" });
    }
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
      await saveRecipe({ recipeId: recipe?.id ?? null, values: validation.values });
      invalidate();
      onSaved(
        recipe
          ? `Рецептата „${validation.values.name}“ е обновена.`
          : `Рецептата „${validation.values.name}“ е създадена.`,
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
      title={recipe ? "Редакция на рецепта" : "Нова рецепта"}
      description={
        recipe
          ? "Промените не засягат вече записаните стойности в дневника."
          : "Съставките се изчисляват за 100 г × грамове. Стойностите за порция се получават автоматично."
      }
      wide
    >
      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <Field label="Име на рецептата *" error={showErrors?.name}>
            <Input
              value={draft.name}
              onChange={(event) => update({ name: event.target.value })}
              placeholder="Например Ориз с масло"
            />
          </Field>
          <Field label="Брой порции *" error={showErrors?.servingsCount}>
            <Input
              inputMode="decimal"
              value={draft.servingsCount}
              onChange={(event) => update({ servingsCount: event.target.value })}
            />
          </Field>
        </div>

        <Field label="Описание (по избор)">
          <Textarea
            value={draft.description}
            onChange={(event) => update({ description: event.target.value })}
            placeholder="Кратки бележки за приготвяне"
          />
        </Field>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-xl font-semibold">Съставки</h3>
            <Button variant="secondary" onClick={addIngredient}>
              <Plus className="size-4" aria-hidden="true" />
              Добави съставка
            </Button>
          </div>
          {showErrors?.ingredients ? (
            <p className="mt-2 text-xs font-semibold text-coral">{showErrors.ingredients}</p>
          ) : null}

          {draft.ingredients.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-dashed border-ink/15 bg-canvas/60 p-4 text-sm text-ink/50">
              Още няма съставки. Добави поне една — от локалния каталог или ръчно с нейните
              стойности за 100 г.
            </p>
          ) : (
            <ul className="mt-3 space-y-3">
              {draft.ingredients.map((row, index) => {
                const preview = previews[row.key];
                const rowError = showErrors?.rows[row.key];
                return (
                  <li key={row.key} className="rounded-2xl border border-ink/10 bg-canvas/60 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-ink/65">Съставка {index + 1}</h4>
                      <Button
                        variant="ghost"
                        onClick={() => removeIngredient(row.key)}
                        aria-label={`Премахни съставка ${index + 1}`}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        Премахни
                      </Button>
                    </div>

                    <div className="mt-2 grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
                      {row.mode === "catalog" ? (
                        <FoodPicker
                          value={row.food}
                          onChange={(food) =>
                            updateIngredient(row.key, {
                              foodId: food?.id ?? null,
                              food,
                              label: food ? foodDisplayLabel(food) : "",
                            })
                          }
                          label={`Храна за съставка ${index + 1}`}
                        />
                      ) : (
                        <Field label={`Име на съставка ${index + 1}`}>
                          <Input
                            value={row.label}
                            onChange={(event) =>
                              updateIngredient(row.key, { label: event.target.value })
                            }
                            placeholder="Например зехтин"
                          />
                        </Field>
                      )}
                      <Field label="Грамове">
                        <Input
                          inputMode="decimal"
                          value={row.grams}
                          onChange={(event) =>
                            updateIngredient(row.key, { grams: event.target.value })
                          }
                          placeholder="Например 150"
                        />
                      </Field>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                        Въведи като:
                      </span>
                      <Button
                        variant={row.mode === "catalog" ? "primary" : "secondary"}
                        aria-pressed={row.mode === "catalog"}
                        className="px-3 py-1 text-xs"
                        onClick={() => changeMode(row, "catalog")}
                      >
                        Храна от каталога
                      </Button>
                      <Button
                        variant={row.mode === "manual" ? "primary" : "secondary"}
                        aria-pressed={row.mode === "manual"}
                        className="px-3 py-1 text-xs"
                        onClick={() => changeMode(row, "manual")}
                      >
                        Ръчно въвеждане
                      </Button>
                    </div>

                    {row.mode === "manual" ? (
                      <div className="mt-3 grid gap-3 sm:grid-cols-5">
                        <Field label="kcal / 100 г *">
                          <Input
                            inputMode="decimal"
                            value={row.kcal100}
                            onChange={(event) =>
                              updateIngredient(row.key, { kcal100: event.target.value })
                            }
                          />
                        </Field>
                        <Field label="Протеин / 100 г">
                          <Input
                            inputMode="decimal"
                            value={row.protein100}
                            onChange={(event) =>
                              updateIngredient(row.key, { protein100: event.target.value })
                            }
                          />
                        </Field>
                        <Field label="Въгл. / 100 г">
                          <Input
                            inputMode="decimal"
                            value={row.carbs100}
                            onChange={(event) =>
                              updateIngredient(row.key, { carbs100: event.target.value })
                            }
                          />
                        </Field>
                        <Field label="Мазнини / 100 г">
                          <Input
                            inputMode="decimal"
                            value={row.fat100}
                            onChange={(event) =>
                              updateIngredient(row.key, { fat100: event.target.value })
                            }
                          />
                        </Field>
                        <Field label="Фибри / 100 г">
                          <Input
                            inputMode="decimal"
                            value={row.fiber100}
                            onChange={(event) =>
                              updateIngredient(row.key, { fiber100: event.target.value })
                            }
                          />
                        </Field>
                      </div>
                    ) : null}

                    {preview?.nutrients && preview.grams != null ? (
                      <p className="mt-2 text-xs leading-5 text-ink/55">
                        За {formatNutrient(preview.grams, 1)} г:{" "}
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
          <h3 className="font-display text-xl font-semibold">Обобщение</h3>
          {validation.values ? (
            <div className="mt-3 space-y-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                  Общо за рецептата
                </p>
                <NutritionValues
                  values={nutritionViewFromMacroValues(validation.values.total)}
                  className="mt-2"
                />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                  За 1 порция (от {numberInputValue(validation.values.servingsCount)})
                </p>
                <NutritionValues
                  values={nutritionViewFromMacroValues(validation.values.perServing)}
                  className="mt-2"
                />
              </div>
            </div>
          ) : (
            <p className="mt-2 text-sm text-ink/50">
              Попълни име, брой порции и всички съставки, за да видиш изчислението.
            </p>
          )}
        </div>

        {submitError ? <Alert tone="danger">{submitError}</Alert> : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={saving}>
            {saving ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}
            {recipe ? "Запази промените" : "Създай рецепта"}
          </Button>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Отказ
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}

export function RecipeFormDialog({
  recipe,
  ingredients,
  onClose,
  onSaved,
}: {
  recipe: RecipeRow | null;
  ingredients: RecipeIngredientRow[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const foodIds = ingredients.map((row) => row.food_id).filter((id): id is number => id != null);
  const foodsQuery = useFoodsByIds(foodIds, recipe != null);

  if (recipe != null && foodsQuery.isLoading) {
    return (
      <AppDialog
        open
        onOpenChange={(open) => {
          if (!open) {
            onClose();
          }
        }}
        title="Редакция на рецепта"
        wide
      >
        <Alert tone="info">
          <span className="inline-flex items-center gap-2">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            Зареждам съставките…
          </span>
        </Alert>
      </AppDialog>
    );
  }

  if (recipe != null && foodsQuery.isError) {
    return (
      <AppDialog
        open
        onOpenChange={(open) => {
          if (!open) {
            onClose();
          }
        }}
        title="Редакция на рецепта"
        wide
      >
        <div className="space-y-3">
          <Alert tone="danger">
            Съставките не можаха да се заредят. {errorMessage(foodsQuery.error)}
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

  return (
    <RecipeForm
      key={recipe ? `edit-${recipe.id}` : "create"}
      recipe={recipe}
      initialDraft={initialRecipeDraft(recipe, ingredients, foodsById)}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
}
