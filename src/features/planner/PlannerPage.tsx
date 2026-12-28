import { useMutation } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Badge, Button, PageHeader, Panel, Stat } from "../../components/ui";
import { useDbData, useDbInvalidate } from "../../db/hooks";
import type {
  GoalsRow,
  GroceryItemRow,
  MealPlanItemRow,
  MealPlanRow,
  MealSlotRow,
  RecipeIngredientRow,
  RecipeRow,
  SavedMealItemRow,
  SavedMealRow,
} from "../../db/models";
import {
  formatDisplayDate,
  weekDates as getWeekDates,
  shiftIsoDate,
  startOfIsoWeek,
  todayIso,
  weekdayLabel,
} from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";
import {
  averageNutrition,
  buildPlannerWeekView,
  buildRecipeNutritionMap,
  buildSavedMealNutritionMap,
  type PlannerDayView,
  planItemDisplayName,
  sumNutrition,
} from "./calculations";
import { GroceryPanel } from "./GroceryPanel";
import {
  ConfirmDialog,
  CopyDayDialog,
  ItemFormDialog,
  SuggestionDialog,
  SwapDialog,
} from "./PlannerDialogs";
import {
  addManualGroceryItem,
  addPlanItem,
  clearGroceryChecks,
  copyPlanDay,
  ensurePlanForWeek,
  type ManualGroceryInput,
  removeGroceryItem,
  removePlanItem,
  setGroceryItemChecked,
  swapPlanItems,
  syncGroceryForPlan,
  updatePlanItem,
} from "./plannerData";
import { SuggestionsPanel } from "./SuggestionsPanel";
import { buildSuggestionRecipes, type DaySuggestion } from "./suggestions";
import { WeekBoard } from "./WeekBoard";

const EMPTY_SLOTS: MealSlotRow[] = [];
const EMPTY_GOALS: GoalsRow[] = [];
const EMPTY_RECIPES: RecipeRow[] = [];
const EMPTY_INGREDIENTS: RecipeIngredientRow[] = [];
const EMPTY_SAVED_MEALS: SavedMealRow[] = [];
const EMPTY_SAVED_MEAL_ITEMS: SavedMealItemRow[] = [];
const EMPTY_PLAN_ITEMS: MealPlanItemRow[] = [];
const EMPTY_GROCERIES: GroceryItemRow[] = [];

type AddDialogState = { date: string; mealId?: number };
type Notice = { tone: "info" | "warning" | "danger"; text: string };

function WeekSummary({ days }: { days: readonly PlannerDayView[] }) {
  const totals = sumNutrition(days.map((day) => day.totals));
  const average = averageNutrition(totals, 7);
  const goalTotals = sumNutrition(
    days.flatMap((day) =>
      day.goal
        ? [
            {
              kcal: day.goal.calories,
              protein_g: day.goal.protein_g,
              carbs_g: day.goal.carbs_g,
              fat_g: day.goal.fat_g,
              fiber_g: 0,
            },
          ]
        : [],
    ),
  );
  const goalDaysCount = days.filter((day) => day.goal != null).length;
  const plannedDays = days.filter((day) => day.itemCount > 0).length;

  return (
    <Panel className="mb-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-2xl font-semibold sm:text-3xl">Седмични сборове</h2>
          <p className="mt-1 text-sm leading-6 text-ink/55">
            Общо за седмицата и средно на ден (7 дни).
          </p>
        </div>
        <Badge tone="neutral">{plannedDays} от 7 дни с план</Badge>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <Stat
          label="Калории"
          value={formatNutrient(totals.kcal, 0)}
          unit="kcal"
          hint={`Средно ${formatNutrient(average.kcal, 0)} kcal на ден`}
          accent
        />
        <Stat
          label="Протеин"
          value={formatNutrient(totals.protein_g, 0)}
          unit="г"
          hint={`Средно ${formatNutrient(average.protein_g, 0)} г на ден`}
        />
        <Stat
          label="Въглехидрати"
          value={formatNutrient(totals.carbs_g, 0)}
          unit="г"
          hint={`Средно ${formatNutrient(average.carbs_g, 0)} г на ден`}
        />
        <Stat
          label="Мазнини"
          value={formatNutrient(totals.fat_g, 0)}
          unit="г"
          hint={`Средно ${formatNutrient(average.fat_g, 0)} г на ден`}
        />
        <Stat
          label="Фибри"
          value={formatNutrient(totals.fiber_g, 1)}
          unit="г"
          hint={`Средно ${formatNutrient(average.fiber_g, 1)} г на ден`}
        />
      </div>
      <p className="mt-3 text-xs leading-5 text-ink/50">
        {goalDaysCount === 0
          ? "Няма активна цел за дните в тази седмица."
          : `Цели за седмицата${goalDaysCount < 7 ? ` (по активни цели за ${goalDaysCount} от 7 дни)` : ""}: ${formatNutrient(goalTotals.kcal, 0)} kcal · ${formatNutrient(goalTotals.protein_g, 0)} г протеин · ${formatNutrient(goalTotals.carbs_g, 0)} г въглехидрати · ${formatNutrient(goalTotals.fat_g, 0)} г мазнини.`}
      </p>
    </Panel>
  );
}

export function PlannerPage() {
  const invalidate = useDbInvalidate();

  const [weekStart, setWeekStart] = useState(() => startOfIsoWeek(todayIso()));
  const [selectedDate, setSelectedDate] = useState(() => todayIso());
  const [notice, setNotice] = useState<Notice | null>(null);

  const [addDialog, setAddDialog] = useState<AddDialogState | null>(null);
  const [editItem, setEditItem] = useState<MealPlanItemRow | null>(null);
  const [deleteItem, setDeleteItem] = useState<MealPlanItemRow | null>(null);
  const [copySourceDate, setCopySourceDate] = useState<string | null>(null);
  const [swapItem, setSwapItem] = useState<MealPlanItemRow | null>(null);
  const [suggestionDraft, setSuggestionDraft] = useState<DaySuggestion | null>(null);

  const dates = useMemo(() => getWeekDates(weekStart), [weekStart]);
  const weekEnd = dates[6] ?? shiftIsoDate(weekStart, 6);
  const rangeLabel = `${formatDisplayDate(weekStart)} – ${formatDisplayDate(weekEnd)}`;
  const isCurrentWeek = weekStart === startOfIsoWeek(todayIso());

  const slotsQuery = useDbData<MealSlotRow>(
    ["planner", "meal-slots"],
    "SELECT * FROM meal_slots ORDER BY sort_order, id",
  );
  const goalsQuery = useDbData<GoalsRow>(
    ["planner", "goals"],
    "SELECT * FROM goals ORDER BY effective_from",
  );
  const recipesQuery = useDbData<RecipeRow>(
    ["planner", "recipes"],
    "SELECT * FROM recipes ORDER BY name COLLATE NOCASE, id",
  );
  const ingredientsQuery = useDbData<RecipeIngredientRow>(
    ["planner", "recipe-ingredients"],
    "SELECT * FROM recipe_ingredients ORDER BY recipe_id, sort_order, id",
  );
  const savedMealsQuery = useDbData<SavedMealRow>(
    ["planner", "saved-meals"],
    "SELECT * FROM saved_meals ORDER BY name COLLATE NOCASE, id",
  );
  const savedMealItemsQuery = useDbData<SavedMealItemRow>(
    ["planner", "saved-meal-items"],
    "SELECT * FROM saved_meal_items ORDER BY saved_meal_id, sort_order, id",
  );
  const planQuery = useDbData<MealPlanRow>(
    ["planner", "plan", weekStart],
    "SELECT * FROM meal_plans WHERE start_date = ?",
    [weekStart],
  );
  const plan = planQuery.data?.[0] ?? null;
  const planId = plan?.id ?? null;

  const itemsQuery = useDbData<MealPlanItemRow>(
    ["planner", "plan-items", planId],
    "SELECT * FROM meal_plan_items WHERE plan_id = ? ORDER BY date, meal_id, sort_order, id",
    [planId],
    planId != null,
  );
  const groceryQuery = useDbData<GroceryItemRow>(
    ["planner", "grocery", planId],
    "SELECT * FROM grocery_items WHERE plan_id = ? ORDER BY id",
    [planId],
    planId != null,
  );

  const slots = slotsQuery.data ?? EMPTY_SLOTS;
  const goals = goalsQuery.data ?? EMPTY_GOALS;
  const recipes = recipesQuery.data ?? EMPTY_RECIPES;
  const ingredients = ingredientsQuery.data ?? EMPTY_INGREDIENTS;
  const savedMeals = savedMealsQuery.data ?? EMPTY_SAVED_MEALS;
  const savedMealItems = savedMealItemsQuery.data ?? EMPTY_SAVED_MEAL_ITEMS;
  const groceryItems = groceryQuery.data ?? EMPTY_GROCERIES;

  const loadingQueries = [
    slotsQuery,
    goalsQuery,
    recipesQuery,
    ingredientsQuery,
    savedMealsQuery,
    savedMealItemsQuery,
    planQuery,
    itemsQuery,
    groceryQuery,
  ];
  const isLoading = loadingQueries.some((query) => query.isLoading);
  const hasError = loadingQueries.some((query) => query.isError);

  const recipeNutrition = useMemo(
    () => buildRecipeNutritionMap(recipes, ingredients),
    [recipes, ingredients],
  );
  const savedMealNutrition = useMemo(
    () => buildSavedMealNutritionMap(savedMeals, savedMealItems),
    [savedMeals, savedMealItems],
  );
  const recipeNames = useMemo(
    () => new Map(recipes.map((recipe) => [recipe.id, recipe.name])),
    [recipes],
  );
  const savedMealNames = useMemo(
    () => new Map(savedMeals.map((meal) => [meal.id, meal.name])),
    [savedMeals],
  );
  const weekItems = useMemo(
    () =>
      (itemsQuery.data ?? EMPTY_PLAN_ITEMS).filter(
        (item) => item.date >= weekStart && item.date <= weekEnd,
      ),
    [itemsQuery.data, weekStart, weekEnd],
  );
  const days = useMemo(
    () =>
      buildPlannerWeekView({
        weekDates: dates,
        items: weekItems,
        mealSlots: slots,
        recipeNames,
        savedMealNames,
        recipeNutrition,
        savedMealNutrition,
        goals,
      }),
    [
      dates,
      weekItems,
      slots,
      recipeNames,
      savedMealNames,
      recipeNutrition,
      savedMealNutrition,
      goals,
    ],
  );
  const selectedDay = days.find((day) => day.date === selectedDate) ?? days[0] ?? null;
  const suggestionRecipes = useMemo(
    () => buildSuggestionRecipes(recipes, recipeNutrition),
    [recipes, recipeNutrition],
  );
  const usedRecipeIds = useMemo(() => {
    const ids = new Set<number>();
    for (const meal of selectedDay?.meals ?? []) {
      for (const view of meal.items) {
        if (view.item.recipe_id != null) {
          ids.add(view.item.recipe_id);
        }
      }
    }
    return [...ids];
  }, [selectedDay]);

  const syncGroceryMutation = useMutation({
    mutationFn: (planIdToSync: number) => syncGroceryForPlan(planIdToSync),
    onSuccess: async (changed) => {
      if (changed) {
        await invalidate();
      }
    },
  });
  const { mutate: syncGrocery } = syncGroceryMutation;
  const autoSyncedPlans = useRef<Set<number>>(new Set());
  useEffect(() => {
    if (planId == null || isLoading || hasError) {
      return;
    }
    if (autoSyncedPlans.current.has(planId)) {
      return;
    }
    autoSyncedPlans.current.add(planId);
    syncGrocery(planId);
  }, [planId, isLoading, hasError, syncGrocery]);

  const addItemMutation = useMutation({
    mutationFn: addPlanItem,
    onSuccess: async () => {
      await invalidate();
    },
  });
  const updateItemMutation = useMutation({
    mutationFn: updatePlanItem,
    onSuccess: async () => {
      await invalidate();
    },
  });
  const removeItemMutation = useMutation({
    mutationFn: removePlanItem,
    onSuccess: async () => {
      await invalidate();
    },
  });
  const swapItemsMutation = useMutation({
    mutationFn: (pair: { a: MealPlanItemRow; b: MealPlanItemRow }) => swapPlanItems(pair.a, pair.b),
    onSuccess: async () => {
      await invalidate();
    },
  });
  const copyDayMutation = useMutation({
    mutationFn: copyPlanDay,
    onSuccess: async () => {
      await invalidate();
    },
  });
  const toggleGroceryMutation = useMutation({
    mutationFn: (input: { id: number; checked: boolean }) =>
      setGroceryItemChecked(input.id, input.checked),
    onSuccess: async () => {
      await invalidate();
    },
  });
  const removeGroceryMutation = useMutation({
    mutationFn: removeGroceryItem,
    onSuccess: async () => {
      await invalidate();
    },
  });
  const clearGroceryMutation = useMutation({
    mutationFn: clearGroceryChecks,
    onSuccess: async () => {
      await invalidate();
    },
  });
  const addManualGroceryMutation = useMutation({
    mutationFn: async (args: {
      planId: number | null;
      weekStart: string;
      input: ManualGroceryInput;
    }) => {
      const targetPlanId = args.planId ?? (await ensurePlanForWeek(args.weekStart));
      await addManualGroceryItem(targetPlanId, args.input);
    },
    onSuccess: async () => {
      await invalidate();
    },
  });

  function goToWeek(nextStart: string) {
    setWeekStart(nextStart);
    const today = todayIso();
    const nextEnd = shiftIsoDate(nextStart, 6);
    setSelectedDate(today >= nextStart && today <= nextEnd ? today : nextStart);
  }

  function refetchAll() {
    for (const query of loadingQueries) {
      void query.refetch();
    }
  }

  const copySourceDay =
    copySourceDate == null ? null : (days.find((day) => day.date === copySourceDate) ?? null);
  const swapCandidates = useMemo(() => {
    if (!swapItem) {
      return [];
    }
    const slotOrder = new Map(slots.map((slot, index) => [slot.id, index]));
    return weekItems
      .filter((candidate) => candidate.id !== swapItem.id)
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          (slotOrder.get(a.meal_id) ?? 0) - (slotOrder.get(b.meal_id) ?? 0) ||
          a.sort_order - b.sort_order ||
          a.id - b.id,
      )
      .map((candidate) => {
        const mealName = slots.find((slot) => slot.id === candidate.meal_id)?.name ?? "Хранене";
        const name = planItemDisplayName(candidate, recipeNames, savedMealNames);
        return {
          item: candidate,
          label: `${weekdayLabel(candidate.date)} ${formatDisplayDate(candidate.date)} · ${mealName} — ${name}`,
        };
      });
  }, [swapItem, weekItems, slots, recipeNames, savedMealNames]);
  const swapItemName = swapItem ? planItemDisplayName(swapItem, recipeNames, savedMealNames) : "";
  const swapMealName = swapItem
    ? (slots.find((slot) => slot.id === swapItem.meal_id)?.name ?? "Хранене")
    : "";

  return (
    <div>
      <PageHeader
        eyebrow="План"
        title="Седмицата, подготвена предварително"
        description="Подреди седмичното меню от личните си рецепти, запазени ястия и кратки ръчни записи. След това виж дневните сборове и списъка за пазаруване."
        actions={
          <Button
            onClick={() => setAddDialog({ date: selectedDate })}
            disabled={isLoading || hasError}
          >
            <Plus className="size-4" aria-hidden="true" />
            Добави елемент
          </Button>
        }
      />

      {notice ? (
        <div className="mb-4">
          <Alert tone={notice.tone}>
            <span className="flex items-start justify-between gap-2">
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Скрий съобщението"
                className="-my-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-full text-ink/50 transition hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </span>
          </Alert>
        </div>
      ) : null}

      <Panel className="mb-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink/45">Седмица</p>
            <h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">{rangeLabel}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => goToWeek(shiftIsoDate(weekStart, -7))}
              aria-label="Предишна седмица"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
              Предишна
            </Button>
            <Button
              variant={isCurrentWeek ? "primary" : "secondary"}
              onClick={() => goToWeek(startOfIsoWeek(todayIso()))}
            >
              Тази седмица
            </Button>
            <Button
              variant="secondary"
              onClick={() => goToWeek(shiftIsoDate(weekStart, 7))}
              aria-label="Следваща седмица"
            >
              Следваща
              <ChevronRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </Panel>

      {isLoading ? (
        <Panel>
          <div role="status" className="flex items-center gap-3 text-sm text-ink/60">
            <span
              className="size-5 animate-spin rounded-full border-2 border-forest/30 border-t-forest"
              aria-hidden="true"
            />
            Зареждане на седмичния план…
          </div>
        </Panel>
      ) : hasError ? (
        <Panel>
          <Alert tone="danger">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Не успяхме да заредим планера. Провери дали локалната база работи и опитай отново.
              </span>
              <Button variant="secondary" onClick={refetchAll}>
                Опитай отново
              </Button>
            </div>
          </Alert>
        </Panel>
      ) : (
        <>
          <WeekSummary days={days} />
          <WeekBoard
            days={days}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            onAdd={(date, mealId) => setAddDialog({ date, mealId })}
            onEdit={setEditItem}
            onSwap={setSwapItem}
            onDelete={setDeleteItem}
            onCopyDay={setCopySourceDate}
          />
          {selectedDay ? (
            <SuggestionsPanel
              date={selectedDay.date}
              remaining={selectedDay.remaining}
              recipes={suggestionRecipes}
              usedRecipeIds={usedRecipeIds}
              onAdd={setSuggestionDraft}
            />
          ) : null}
          <GroceryPanel
            weekRangeLabel={rangeLabel}
            items={groceryItems}
            onRebuild={async () => {
              if (planId == null) {
                return;
              }
              await syncGroceryMutation.mutateAsync(planId);
            }}
            onToggle={async (id, checked) => {
              await toggleGroceryMutation.mutateAsync({ id, checked });
            }}
            onDelete={async (item) => {
              await removeGroceryMutation.mutateAsync(item);
            }}
            onAddManual={async (input) => {
              await addManualGroceryMutation.mutateAsync({ planId, weekStart, input });
            }}
            onClearChecked={async () => {
              if (planId == null) {
                return;
              }
              await clearGroceryMutation.mutateAsync(planId);
            }}
          />
        </>
      )}

      {addDialog ? (
        <ItemFormDialog
          mode="create"
          defaultDate={addDialog.date}
          defaultMealId={addDialog.mealId}
          weekDates={dates}
          mealSlots={slots}
          recipes={recipes}
          savedMeals={savedMeals}
          recipeNutrition={recipeNutrition}
          savedMealNutrition={savedMealNutrition}
          onClose={() => setAddDialog(null)}
          onSubmit={async (values) => {
            await addItemMutation.mutateAsync(values);
            setAddDialog(null);
          }}
        />
      ) : null}

      {editItem ? (
        <ItemFormDialog
          mode="edit"
          item={editItem}
          defaultDate={editItem.date}
          defaultMealId={editItem.meal_id}
          weekDates={dates}
          mealSlots={slots}
          recipes={recipes}
          savedMeals={savedMeals}
          recipeNutrition={recipeNutrition}
          savedMealNutrition={savedMealNutrition}
          onClose={() => setEditItem(null)}
          onSubmit={async (values) => {
            await updateItemMutation.mutateAsync({
              id: editItem.id,
              date: values.date,
              mealId: values.mealId,
              recipeId: values.recipeId,
              savedMealId: values.savedMealId,
              label: values.label,
              servings: values.servings,
            });
            setEditItem(null);
          }}
        />
      ) : null}

      {deleteItem ? (
        <ConfirmDialog
          description={`${planItemDisplayName(deleteItem, recipeNames, savedMealNames)} — ${formatDisplayDate(deleteItem.date)}, ${slots.find((slot) => slot.id === deleteItem.meal_id)?.name ?? "хранене"}.`}
          onClose={() => setDeleteItem(null)}
          onConfirm={async () => {
            await removeItemMutation.mutateAsync({
              id: deleteItem.id,
              plan_id: deleteItem.plan_id,
            });
            setDeleteItem(null);
          }}
        />
      ) : null}

      {copySourceDate ? (
        <CopyDayDialog
          sourceDate={copySourceDate}
          itemCount={copySourceDay?.itemCount ?? 0}
          onClose={() => setCopySourceDate(null)}
          onSubmit={async (targetDate) => {
            if (planId == null) {
              throw new Error("Няма план за тази седмица.");
            }
            await copyDayMutation.mutateAsync({
              sourcePlanId: planId,
              sourceDate: copySourceDate,
              targetDate,
            });
            const targetWeekStart = startOfIsoWeek(targetDate);
            setNotice({
              tone: "info",
              text:
                targetWeekStart === weekStart
                  ? `Денят е копиран в ${formatDisplayDate(targetDate)}.`
                  : `Денят е копиран в ${formatDisplayDate(targetDate)} (седмица ${formatDisplayDate(targetWeekStart)} – ${formatDisplayDate(shiftIsoDate(targetWeekStart, 6))}). При нужда там е създаден нов план.`,
            });
            setCopySourceDate(null);
          }}
        />
      ) : null}

      {swapItem ? (
        <SwapDialog
          itemName={swapItemName}
          currentDate={swapItem.date}
          currentMealName={swapMealName}
          candidates={swapCandidates}
          onClose={() => setSwapItem(null)}
          onSubmit={async (other) => {
            await swapItemsMutation.mutateAsync({ a: swapItem, b: other });
            setSwapItem(null);
          }}
        />
      ) : null}

      {suggestionDraft && selectedDay ? (
        <SuggestionDialog
          date={selectedDay.date}
          suggestion={{
            recipeId: suggestionDraft.recipeId,
            name: suggestionDraft.name,
            kcal: suggestionDraft.kcal,
          }}
          mealSlots={slots}
          remainingKcal={selectedDay.remaining?.kcal ?? null}
          onClose={() => setSuggestionDraft(null)}
          onSubmit={async (values) => {
            await addItemMutation.mutateAsync({
              date: values.date,
              mealId: values.mealId,
              recipeId: values.recipeId,
              savedMealId: null,
              label: values.label,
              servings: values.servings,
            });
            setSuggestionDraft(null);
          }}
        />
      ) : null}
    </div>
  );
}
