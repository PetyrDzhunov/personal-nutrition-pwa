import { LoaderCircle, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Alert, AppDialog, Badge, Button, EmptyState, Panel } from "../../components/ui";
import { useDbInvalidate } from "../../db/hooks";
import type { RecipeIngredientRow, RecipeRow } from "../../db/models";
import { formatNutrient, type MacroValues, scaleNutrients } from "../../lib/nutrition";
import { DiaryAddDialog } from "./DiaryAddDialog";
import { useRecipesData } from "./foodsData";
import { deleteRecipe } from "./foodsDb";
import {
  buildRecipeDiaryInsert,
  errorMessage,
  nutritionViewFromMacroValues,
  recipeSummary,
} from "./foodsLogic";
import { NutritionValues } from "./NutritionDisplay";
import { RecipeFormDialog } from "./RecipeFormDialog";

export function RecipesPanel() {
  const invalidate = useDbInvalidate();
  const { recipes, ingredients, isLoading, error, refetch } = useRecipesData();
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<{ recipe: RecipeRow | null } | null>(null);
  const [diaryRecipe, setDiaryRecipe] = useState<{
    recipe: RecipeRow;
    perServing: MacroValues;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<RecipeRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function ingredientsFor(recipeId: number): RecipeIngredientRow[] {
    return ingredients.filter((row) => row.recipe_id === recipeId);
  }

  async function handleDelete() {
    if (!pendingDelete) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteRecipe(pendingDelete.id);
      invalidate();
      setNotice(`Рецептата „${pendingDelete.name}“ е изтрита. Дневникът остава непроменен.`);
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
            <h2 className="font-display text-2xl font-semibold">Рецепти</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-ink/55">
              Съставките се изчисляват за 100 г × грамове, а стойностите за порция — автоматично.
              Записът в дневника пази моментна снимка.
            </p>
          </div>
          <Button onClick={() => setForm({ recipe: null })}>
            <Plus className="size-4" aria-hidden="true" />
            Нова рецепта
          </Button>
        </div>

        <div className="mt-4 space-y-3">
          {isLoading ? (
            <Alert tone="info">
              <span className="inline-flex items-center gap-2">
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                Зареждам рецептите…
              </span>
            </Alert>
          ) : error ? (
            <div className="space-y-2">
              <Alert tone="danger">Рецептите не можаха да се заредят. {errorMessage(error)}</Alert>
              <Button variant="secondary" onClick={refetch}>
                Опитай отново
              </Button>
            </div>
          ) : recipes.length === 0 ? (
            <EmptyState
              title="Още няма рецепти"
              description="Създай рецепта от съставки — от локалния каталог или ръчно с техните стойности за 100 г. Ще виждаш общото и стойностите за една порция."
            >
              <Button onClick={() => setForm({ recipe: null })}>
                <Plus className="size-4" aria-hidden="true" />
                Нова рецепта
              </Button>
            </EmptyState>
          ) : (
            <>
              <p className="text-sm font-semibold text-ink/70">Рецепти: {recipes.length}</p>
              <ul className="space-y-3">
                {recipes.map((recipe) => {
                  const rows = ingredientsFor(recipe.id);
                  const summary = recipeSummary(recipe, rows);
                  return (
                    <li key={recipe.id}>
                      <article className="rounded-3xl border border-ink/10 bg-white/60 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="break-words font-display text-xl font-semibold">
                              {recipe.name}
                            </h3>
                            {recipe.description ? (
                              <p className="mt-1 whitespace-pre-line text-sm leading-6 text-ink/55">
                                {recipe.description}
                              </p>
                            ) : null}
                          </div>
                          <Badge tone="forest">
                            {formatNutrient(recipe.servings_count, 2)} порции
                          </Badge>
                        </div>

                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          <div>
                            <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                              Общо за рецептата
                            </p>
                            <NutritionValues
                              values={nutritionViewFromMacroValues(summary.total)}
                              className="mt-2"
                            />
                          </div>
                          <div>
                            <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                              За 1 порция
                            </p>
                            <NutritionValues
                              values={nutritionViewFromMacroValues(summary.perServing)}
                              className="mt-2"
                            />
                          </div>
                        </div>

                        <div className="mt-3">
                          <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                            Съставки
                          </p>
                          {rows.length === 0 ? (
                            <p className="mt-1 text-sm text-ink/50">Няма записани съставки.</p>
                          ) : (
                            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink/65">
                              {rows.map((row) => (
                                <li key={row.id}>
                                  {row.label} — {formatNutrient(row.grams, 1)} г,{" "}
                                  {formatNutrient(row.kcal, 0)} kcal
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="mt-4 flex flex-wrap gap-2">
                          <Button
                            onClick={() =>
                              setDiaryRecipe({ recipe, perServing: summary.perServing })
                            }
                            disabled={rows.length === 0}
                          >
                            Добави в дневник
                          </Button>
                          <Button variant="secondary" onClick={() => setForm({ recipe })}>
                            <Pencil className="size-4" aria-hidden="true" />
                            Редактирай
                          </Button>
                          <Button
                            variant="danger"
                            onClick={() => {
                              setDeleteError(null);
                              setPendingDelete(recipe);
                            }}
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                            Изтрий
                          </Button>
                        </div>
                        {rows.length === 0 ? (
                          <p className="mt-2 text-xs text-ink/45">
                            Добави съставки, за да може рецептата да се запише в дневника.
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
        <RecipeFormDialog
          key={form.recipe ? `edit-${form.recipe.id}` : "create"}
          recipe={form.recipe}
          ingredients={form.recipe ? ingredientsFor(form.recipe.id) : []}
          onClose={() => setForm(null)}
          onSaved={(message) => setNotice(message)}
        />
      ) : null}

      {diaryRecipe ? (
        <DiaryAddDialog
          title={`Добави „${diaryRecipe.recipe.name}“ в дневника`}
          description="Избери дата, хранене и брой порции. Записва се моментна снимка на стойностите за една порция, умножена по броя порции."
          countLabel="Брой порции"
          countHint="Стойностите се умножават по този брой."
          preview={(count) => {
            const scaled = scaleNutrients(diaryRecipe.perServing, count);
            return (
              <div>
                <p className="text-sm font-semibold">За {formatNutrient(count, 2)} порции</p>
                <NutritionValues values={nutritionViewFromMacroValues(scaled)} className="mt-2" />
              </div>
            );
          }}
          onAdd={({ date, mealId, count }) =>
            buildRecipeDiaryInsert({
              recipe: diaryRecipe.recipe,
              perServing: diaryRecipe.perServing,
              date,
              mealId,
              servings: count,
            })
          }
          onClose={() => setDiaryRecipe(null)}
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
          title="Изтриване на рецепта"
        >
          <div className="space-y-4">
            <p className="text-sm leading-6">
              Сигурно ли е, че искаш да изтриеш рецептата „
              <span className="font-semibold">{pendingDelete.name}</span>“?
            </p>
            <Alert tone="info">
              Записите в дневника остават непроменени. Запазените ястия, които използват рецептата,
              запазват своите моментни стойности.
            </Alert>
            {deleteError ? <Alert tone="danger">{deleteError}</Alert> : null}
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" onClick={() => void handleDelete()} disabled={deleting}>
                {deleting ? (
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="size-4" aria-hidden="true" />
                )}
                Изтрий рецептата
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
