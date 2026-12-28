import { LoaderCircle, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Alert, AppDialog, Badge, Button, EmptyState, Panel } from "../../components/ui";
import { useDbInvalidate } from "../../db/hooks";
import type { SavedMealItemRow, SavedMealRow } from "../../db/models";
import { formatNutrient, type MacroValues, scaleNutrients } from "../../lib/nutrition";
import { DiaryAddDialog } from "./DiaryAddDialog";
import { useRecipesData, useSavedMealsData } from "./foodsData";
import { deleteSavedMeal } from "./foodsDb";
import {
  buildRecipeLookup,
  buildSavedMealDiaryInsert,
  errorMessage,
  nutritionViewFromMacroValues,
  savedMealTotal,
} from "./foodsLogic";
import { NutritionValues } from "./NutritionDisplay";
import { SavedMealFormDialog } from "./SavedMealFormDialog";

export function SavedMealsPanel() {
  const invalidate = useDbInvalidate();
  const mealsData = useSavedMealsData();
  const recipesData = useRecipesData();
  const recipeLookup = buildRecipeLookup(recipesData.recipes, recipesData.ingredients);
  const isLoading = mealsData.isLoading || recipesData.isLoading;
  const error = mealsData.error ?? recipesData.error ?? null;

  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<{ meal: SavedMealRow | null } | null>(null);
  const [diaryMeal, setDiaryMeal] = useState<{
    meal: SavedMealRow;
    total: MacroValues;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<SavedMealRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function itemsFor(mealId: number): SavedMealItemRow[] {
    return mealsData.items.filter((item) => item.saved_meal_id === mealId);
  }

  function retry() {
    mealsData.refetch();
    recipesData.refetch();
  }

  async function handleDelete() {
    if (!pendingDelete) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteSavedMeal(pendingDelete.id);
      invalidate();
      setNotice(`Ястието „${pendingDelete.name}“ е изтрито. Дневникът остава непроменен.`);
      setPendingDelete(null);
    } catch (cause) {
      setDeleteError(errorMessage(cause));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      {notice ? <Alert tone="info">{notice}</Alert> : null}

      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-semibold">Запазени ястия</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-ink/55">
              Комбинирай храни и рецепти в ястие и го записвай в дневника с едно действие.
              Стойностите се пазят като моментна снимка.
            </p>
          </div>
          <Button onClick={() => setForm({ meal: null })}>
            <Plus className="size-4" aria-hidden="true" />
            Ново ястие
          </Button>
        </div>

        <div className="mt-4 space-y-3">
          {isLoading ? (
            <Alert tone="info">
              <span className="inline-flex items-center gap-2">
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                Зареждам ястията…
              </span>
            </Alert>
          ) : error ? (
            <div className="space-y-2">
              <Alert tone="danger">Ястията не можаха да се заредят. {errorMessage(error)}</Alert>
              <Button variant="secondary" onClick={retry}>
                Опитай отново
              </Button>
            </div>
          ) : mealsData.meals.length === 0 ? (
            <EmptyState
              title="Още няма запазени ястия"
              description="Създай ястие от храни в грамове и рецепти в порции. Ще виждаш общото за цялото ястие и ще го записваш в дневника с едно натискане."
            >
              <Button onClick={() => setForm({ meal: null })}>
                <Plus className="size-4" aria-hidden="true" />
                Ново ястие
              </Button>
            </EmptyState>
          ) : (
            <>
              <p className="text-sm font-semibold text-ink/70">
                Запазени ястия: {mealsData.meals.length}
              </p>
              <ul className="space-y-3">
                {mealsData.meals.map((meal) => {
                  const rows = itemsFor(meal.id);
                  const total = savedMealTotal(rows);
                  return (
                    <li key={meal.id}>
                      <article className="rounded-3xl border border-ink/10 bg-white/60 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h3 className="break-words font-display text-xl font-semibold">
                            {meal.name}
                          </h3>
                          <Badge tone="forest">Елементи: {rows.length}</Badge>
                        </div>

                        <NutritionValues
                          values={nutritionViewFromMacroValues(total)}
                          className="mt-3"
                        />

                        <div className="mt-3">
                          <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                            Съдържание
                          </p>
                          {rows.length === 0 ? (
                            <p className="mt-1 text-sm text-ink/50">Няма записани елементи.</p>
                          ) : (
                            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink/65">
                              {rows.map((item) => (
                                <li key={item.id}>
                                  {item.label} —{" "}
                                  {item.grams != null
                                    ? `${formatNutrient(item.grams, 1)} г`
                                    : `${formatNutrient(item.servings, 2)} порц.`}
                                  , {formatNutrient(item.kcal, 0)} kcal
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="mt-4 flex flex-wrap gap-2">
                          <Button
                            onClick={() => setDiaryMeal({ meal, total })}
                            disabled={rows.length === 0}
                          >
                            Добави в дневник
                          </Button>
                          <Button variant="secondary" onClick={() => setForm({ meal })}>
                            <Pencil className="size-4" aria-hidden="true" />
                            Редактирай
                          </Button>
                          <Button
                            variant="danger"
                            onClick={() => {
                              setDeleteError(null);
                              setPendingDelete(meal);
                            }}
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                            Изтрий
                          </Button>
                        </div>
                        {rows.length === 0 ? (
                          <p className="mt-2 text-xs text-ink/45">
                            Добави елементи, за да може ястието да се запише в дневника.
                          </p>
                        ) : null}
                      </article>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </Panel>

      {form ? (
        <SavedMealFormDialog
          key={form.meal ? `edit-${form.meal.id}` : "create"}
          meal={form.meal}
          items={form.meal ? itemsFor(form.meal.id) : []}
          recipes={recipesData.recipes}
          recipeLookup={recipeLookup}
          onClose={() => setForm(null)}
          onSaved={(message) => setNotice(message)}
        />
      ) : null}

      {diaryMeal ? (
        <DiaryAddDialog
          title={`Добави „${diaryMeal.meal.name}“ в дневника`}
          description="Избери дата, хранене и брой ястия. Записва се моментна снимка на ястието, умножена по броя."
          countLabel="Брой ястия"
          countHint="Например 1 за едно ястие."
          preview={(count) => {
            const scaled = scaleNutrients(diaryMeal.total, count);
            return (
              <div>
                <p className="text-sm font-semibold">За {formatNutrient(count, 2)} ястия</p>
                <NutritionValues values={nutritionViewFromMacroValues(scaled)} className="mt-2" />
              </div>
            );
          }}
          onAdd={({ date, mealId, count }) =>
            buildSavedMealDiaryInsert({
              savedMeal: diaryMeal.meal,
              total: diaryMeal.total,
              date,
              mealId,
              count,
            })
          }
          onClose={() => setDiaryMeal(null)}
          onAdded={(message) => setNotice(message)}
        />
      ) : null}

      {pendingDelete ? (
        <AppDialog
          open
          onOpenChange={(open) => {
            if (!open && !deleting) {
              setPendingDelete(null);
            }
          }}
          title="Изтриване на ястие"
        >
          <div className="space-y-4">
            <p className="text-sm leading-6">
              Сигурно ли е, че искаш да изтриеш ястието „
              <span className="font-semibold">{pendingDelete.name}</span>“?
            </p>
            <Alert tone="info">
              Записите в дневника остават непроменени. Храните и рецептите, от които е съставено
              ястието, не се изтриват.
            </Alert>
            {deleteError ? <Alert tone="danger">{deleteError}</Alert> : null}
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" onClick={() => void handleDelete()} disabled={deleting}>
                {deleting ? (
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="size-4" aria-hidden="true" />
                )}
                Изтрий ястието
              </Button>
              <Button
                variant="secondary"
                onClick={() => setPendingDelete(null)}
                disabled={deleting}
              >
                Отказ
              </Button>
            </div>
          </div>
        </AppDialog>
      ) : null}
    </div>
  );
}
