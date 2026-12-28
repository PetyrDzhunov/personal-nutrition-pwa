import { LoaderCircle, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Alert, AppDialog, Badge, Button, EmptyState, Panel } from "../../components/ui";
import { useDbInvalidate } from "../../db/hooks";
import type { FoodRow, FoodServingRow } from "../../db/models";
import { formatNutrient } from "../../lib/nutrition";
import { useOwnFoodsData } from "./foodsData";
import { deleteOwnFood } from "./foodsDb";
import {
  emptyOwnFoodDraft,
  errorMessage,
  FOOD_SOURCE_LABEL,
  FOOD_SOURCE_TONE,
  formatSourceDate,
  hasIncompleteNutrition,
  nutritionViewFromFood,
  type OwnFoodDraft,
  ownFoodDraftFromFood,
} from "./foodsLogic";
import { NutritionValues } from "./NutritionDisplay";
import { OwnFoodFormDialog } from "./OwnFoodFormDialog";

export type OwnFoodDialogRequest =
  | { kind: "create"; initialDraft: OwnFoodDraft }
  | { kind: "edit"; food: FoodRow; servings: FoodServingRow[] };

export function OwnFoodsPanel({
  dialog,
  onDialogChange,
}: {
  dialog: OwnFoodDialogRequest | null;
  onDialogChange: (request: OwnFoodDialogRequest | null) => void;
}) {
  const invalidate = useDbInvalidate();
  const { foods, servings, isLoading, error, refetch } = useOwnFoodsData();
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<FoodRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function servingsFor(foodId: number): FoodServingRow[] {
    return servings.filter((serving) => serving.food_id === foodId);
  }

  function openCreate() {
    onDialogChange({ kind: "create", initialDraft: emptyOwnFoodDraft() });
  }

  async function handleDelete() {
    if (!pendingDelete) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteOwnFood(pendingDelete.id);
      invalidate();
      setNotice(`Храната „${pendingDelete.name}“ е изтрита. Дневникът остава непроменен.`);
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
            <h2 className="font-display text-2xl font-semibold">Собствени храни</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-ink/55">
              Създавай храни от етикета, редактирай ги и ги изтривай. Дневникът пази свои моментни
              снимки и не се променя при редакция.
            </p>
          </div>
          <Button onClick={openCreate}>
            <Plus className="size-4" aria-hidden="true" />
            Нова храна
          </Button>
        </div>

        <div className="mt-4 space-y-3">
          {isLoading ? (
            <Alert tone="info">
              <span className="inline-flex items-center gap-2">
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                Зареждам собствените храни…
              </span>
            </Alert>
          ) : error ? (
            <div className="space-y-2">
              <Alert tone="danger">
                Собствените храни не можаха да се заредят. {errorMessage(error)}
              </Alert>
              <Button variant="secondary" onClick={refetch}>
                Опитай отново
              </Button>
            </div>
          ) : foods.length === 0 ? (
            <EmptyState
              title="Още няма собствени храни"
              description="Създай храна с име, калории и макроси за 100 г — можеш да добавиш и баркод и порции. След това ще я намираш в търсенето и в рецептите."
            >
              <Button onClick={openCreate}>
                <Plus className="size-4" aria-hidden="true" />
                Нова храна
              </Button>
            </EmptyState>
          ) : (
            <>
              <p className="text-sm font-semibold text-ink/70">Собствени храни: {foods.length}</p>
              <ul className="space-y-3">
                {foods.map((food) => {
                  const foodServings = servingsFor(food.id);
                  return (
                    <li key={food.id}>
                      <article className="rounded-3xl border border-ink/10 bg-white/60 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="break-words font-semibold">{food.name}</h3>
                            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink/55">
                              {food.brand ? <span>Марка: {food.brand}</span> : null}
                              {food.barcode ? <span>Баркод: {food.barcode}</span> : null}
                              {food.category ? <span>Категория: {food.category}</span> : null}
                              <span>
                                Промяна:{" "}
                                {formatSourceDate(food.source_updated_at ?? food.updated_at)}
                              </span>
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={FOOD_SOURCE_TONE[food.source]}>
                              {FOOD_SOURCE_LABEL[food.source]}
                            </Badge>
                            {hasIncompleteNutrition(food) ? (
                              <Badge tone="coral">непълен запис</Badge>
                            ) : null}
                          </div>
                        </div>
                        <NutritionValues values={nutritionViewFromFood(food)} className="mt-3" />
                        <p className="mt-2 text-xs leading-5 text-ink/55">
                          За 100 г.{" "}
                          {foodServings.length > 0
                            ? `Порции: ${foodServings
                                .map(
                                  (serving) =>
                                    `${serving.label} (${formatNutrient(serving.grams, 1)} г)`,
                                )
                                .join(", ")}`
                            : "Няма зададени порции — използва се 100 г."}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            onClick={() =>
                              onDialogChange({ kind: "edit", food, servings: foodServings })
                            }
                          >
                            <Pencil className="size-4" aria-hidden="true" />
                            Редактирай
                          </Button>
                          <Button
                            variant="danger"
                            onClick={() => {
                              setDeleteError(null);
                              setPendingDelete(food);
                            }}
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                            Изтрий
                          </Button>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </Panel>

      {dialog ? (
        <OwnFoodFormDialog
          key={
            dialog.kind === "edit"
              ? `edit-${dialog.food.id}`
              : `create-${dialog.initialDraft.barcode}`
          }
          editingFoodId={dialog.kind === "edit" ? dialog.food.id : null}
          initialDraft={
            dialog.kind === "edit"
              ? ownFoodDraftFromFood(dialog.food, dialog.servings)
              : dialog.initialDraft
          }
          onClose={() => onDialogChange(null)}
          onSaved={(message) => setNotice(message)}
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
          title="Изтриване на храна"
        >
          <div className="space-y-4">
            <p className="text-sm leading-6">
              Сигурно ли е, че искаш да изтриеш „
              <span className="font-semibold">{pendingDelete.name}</span>“?
            </p>
            <Alert tone="info">
              Записите в дневника остават непроменени. Съставките в рецепти, които сочат към тази
              храна, запазват стойностите си, но връзката към храната се премахва.
            </Alert>
            {deleteError ? <Alert tone="danger">{deleteError}</Alert> : null}
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" onClick={() => void handleDelete()} disabled={deleting}>
                {deleting ? (
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="size-4" aria-hidden="true" />
                )}
                Изтрий храната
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
