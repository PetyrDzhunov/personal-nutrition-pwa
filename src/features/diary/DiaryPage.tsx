import { Copy } from "lucide-react";
import { useMemo, useState } from "react";
import { Alert, Button, PageHeader, Panel } from "../../components/ui";
import { useDbData } from "../../db/hooks";
import type {
  DiaryEntryRow,
  GoalsRow,
  MealSlotRow,
  ProfileRow,
  RecipeIngredientRow,
  RecipeRow,
  SavedMealItemRow,
  SavedMealRow,
} from "../../db/models";
import {
  formatDisplayDate,
  shiftIsoDate,
  startOfIsoWeek,
  todayIso,
  weekDates,
} from "../../lib/dates";
import { AddEntryDialog } from "./AddEntryDialog";
import { CopyDialog, type CopyInitialScope } from "./CopyDialog";
import { DateNavigator } from "./DateNavigator";
import { DaySummary } from "./DaySummary";
import { DeleteEntryDialog } from "./DeleteEntryDialog";
import { EditEntryDialog } from "./EditEntryDialog";
import { errorMessage, totalsFromEntries, weeklyTotals } from "./logic";
import { MealCard } from "./MealCard";
import { QuickAddDialog } from "./QuickAddDialog";
import { SupplementsPanel } from "./SupplementsPanel";
import { WeekOverview } from "./WeekOverview";

export function DiaryPage() {
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [addMealId, setAddMealId] = useState<number | null>(null);
  const [quickAddMealId, setQuickAddMealId] = useState<number | null>(null);
  const [editingEntry, setEditingEntry] = useState<DiaryEntryRow | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<DiaryEntryRow | null>(null);
  const [copyInitial, setCopyInitial] = useState<CopyInitialScope | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const weekStart = startOfIsoWeek(selectedDate);
  const weekEnd = shiftIsoDate(weekStart, 6);
  const dates = useMemo(() => weekDates(weekStart), [weekStart]);

  const mealSlotsQuery = useDbData<MealSlotRow>(
    ["diary", "meal_slots"],
    "SELECT * FROM meal_slots ORDER BY sort_order, id",
  );
  const entriesQuery = useDbData<DiaryEntryRow>(
    ["diary", "entries", weekStart, weekEnd],
    "SELECT * FROM diary_entries WHERE date >= ? AND date <= ? ORDER BY meal_id, id",
    [weekStart, weekEnd],
  );
  const goalQuery = useDbData<GoalsRow>(
    ["diary", "goal", selectedDate],
    "SELECT * FROM goals WHERE substr(effective_from, 1, 10) <= ? ORDER BY effective_from DESC, id DESC LIMIT 1",
    [selectedDate],
  );
  const profileQuery = useDbData<ProfileRow>(
    ["diary", "profile"],
    "SELECT * FROM profile WHERE id = 1",
  );
  const recipesQuery = useDbData<RecipeRow>(
    ["diary", "recipes"],
    "SELECT * FROM recipes ORDER BY name COLLATE NOCASE, id",
  );
  const recipeIngredientsQuery = useDbData<RecipeIngredientRow>(
    ["diary", "recipe_ingredients"],
    "SELECT * FROM recipe_ingredients ORDER BY recipe_id, sort_order, id",
  );
  const savedMealsQuery = useDbData<SavedMealRow>(
    ["diary", "saved_meals"],
    "SELECT * FROM saved_meals ORDER BY name COLLATE NOCASE, id",
  );
  const savedMealItemsQuery = useDbData<SavedMealItemRow>(
    ["diary", "saved_meal_items"],
    "SELECT * FROM saved_meal_items ORDER BY saved_meal_id, sort_order, id",
  );

  const mealSlots = mealSlotsQuery.data ?? [];
  const entries = entriesQuery.data ?? [];
  const goal = goalQuery.data?.[0] ?? null;
  const profile = profileQuery.data?.[0] ?? null;

  const dayEntries = useMemo(
    () => entries.filter((entry) => entry.date === selectedDate),
    [entries, selectedDate],
  );
  const entriesByMeal = useMemo(() => {
    const map = new Map<number, DiaryEntryRow[]>();
    for (const entry of dayEntries) {
      const list = map.get(entry.meal_id);
      if (list) {
        list.push(entry);
      } else {
        map.set(entry.meal_id, [entry]);
      }
    }
    return map;
  }, [dayEntries]);
  const dayTotals = useMemo(() => totalsFromEntries(dayEntries), [dayEntries]);
  const weekDays = useMemo(() => weeklyTotals(dates, entries), [dates, entries]);

  const loadErrors: string[] = [];
  if (mealSlotsQuery.isError) {
    loadErrors.push(`Храненията не можаха да се заредят: ${errorMessage(mealSlotsQuery.error)}`);
  }
  if (entriesQuery.isError) {
    loadErrors.push(
      `Записите в дневника не можаха да се заредят: ${errorMessage(entriesQuery.error)}`,
    );
  }
  if (goalQuery.isError) {
    loadErrors.push(`Целта не можа да се зареди: ${errorMessage(goalQuery.error)}`);
  }
  if (profileQuery.isError) {
    loadErrors.push(`Профилът не можа да се зареди: ${errorMessage(profileQuery.error)}`);
  }
  if (recipesQuery.isError) {
    loadErrors.push(`Рецептите не можаха да се заредят: ${errorMessage(recipesQuery.error)}`);
  }
  if (recipeIngredientsQuery.isError) {
    loadErrors.push(
      `Съставките на рецептите не можаха да се заредят: ${errorMessage(recipeIngredientsQuery.error)}`,
    );
  }
  if (savedMealsQuery.isError) {
    loadErrors.push(
      `Запазените ястия не можаха да се заредят: ${errorMessage(savedMealsQuery.error)}`,
    );
  }
  if (savedMealItemsQuery.isError) {
    loadErrors.push(
      `Съставките на запазените ястия не можаха да се заредят: ${errorMessage(savedMealItemsQuery.error)}`,
    );
  }

  const coreLoading = mealSlotsQuery.isLoading || entriesQuery.isLoading;
  const coreError = mealSlotsQuery.isError || entriesQuery.isError;

  const displayName = profile?.display_name?.trim();
  const description = displayName
    ? `Здравей, ${displayName}! Записвай храненията си по дни и следи калориите и макросите спрямо целта.`
    : "Записвай храненията си по дни и следи калориите и макросите спрямо целта.";

  function handleSelectDate(nextDate: string) {
    setSelectedDate(nextDate);
    setNotice(null);
  }

  function retryLoad() {
    void mealSlotsQuery.refetch();
    void entriesQuery.refetch();
    void goalQuery.refetch();
    void profileQuery.refetch();
    void recipesQuery.refetch();
    void recipeIngredientsQuery.refetch();
    void savedMealsQuery.refetch();
    void savedMealItemsQuery.refetch();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Дневник"
        title="Храненията, подредени"
        description={description}
        actions={
          <Button variant="secondary" onClick={() => setCopyInitial({ type: "day" })}>
            <Copy className="size-4" aria-hidden="true" />
            Копирай ден
          </Button>
        }
      />

      {notice ? <Alert tone="info">{notice}</Alert> : null}

      <DateNavigator date={selectedDate} onSelectDate={handleSelectDate} />

      <SupplementsPanel key={selectedDate} date={selectedDate} />

      {loadErrors.length > 0 ? (
        <div className="space-y-3">
          {loadErrors.map((message) => (
            <Alert key={message} tone="danger">
              {message}
            </Alert>
          ))}
          <div>
            <Button variant="secondary" onClick={retryLoad}>
              Опитай отново
            </Button>
          </div>
        </div>
      ) : null}

      {coreLoading ? (
        <Panel>
          <p className="text-sm text-ink/60">Зареждане на дневника…</p>
        </Panel>
      ) : coreError ? null : (
        <>
          <DaySummary
            totals={dayTotals}
            goal={goal}
            goalLoading={goalQuery.isLoading}
            goalError={goalQuery.isError}
          />

          {mealSlots.length === 0 ? (
            <Alert tone="warning">
              Няма зададени хранения. Добави хранения в настройките, за да можеш да записваш в
              дневника.
            </Alert>
          ) : (
            <div className="grid gap-5 lg:grid-cols-2">
              {mealSlots.map((slot) => (
                <MealCard
                  key={slot.id}
                  slot={slot}
                  entries={entriesByMeal.get(slot.id) ?? []}
                  onAddFood={(mealId) => setAddMealId(mealId)}
                  onQuickAdd={(mealId) => setQuickAddMealId(mealId)}
                  onCopy={(mealId) => setCopyInitial({ type: "meal", mealId })}
                  onEdit={(entry) => setEditingEntry(entry)}
                  onDelete={(entry) => setDeletingEntry(entry)}
                />
              ))}
            </div>
          )}

          <WeekOverview
            days={weekDays}
            selectedDate={selectedDate}
            onSelectDate={handleSelectDate}
          />
        </>
      )}

      <AddEntryDialog
        open={addMealId != null}
        onOpenChange={(open) => {
          if (!open) {
            setAddMealId(null);
          }
        }}
        date={selectedDate}
        initialMealId={addMealId ?? mealSlots[0]?.id ?? 1}
        mealSlots={mealSlots}
        recipes={recipesQuery.data ?? []}
        recipeIngredients={recipeIngredientsQuery.data ?? []}
        recipesLoading={recipesQuery.isLoading}
        recipesError={recipesQuery.isError ? errorMessage(recipesQuery.error) : null}
        savedMeals={savedMealsQuery.data ?? []}
        savedMealItems={savedMealItemsQuery.data ?? []}
        savedMealsLoading={savedMealsQuery.isLoading}
        savedMealsError={savedMealsQuery.isError ? errorMessage(savedMealsQuery.error) : null}
      />
      <QuickAddDialog
        open={quickAddMealId != null}
        onOpenChange={(open) => {
          if (!open) {
            setQuickAddMealId(null);
          }
        }}
        date={selectedDate}
        initialMealId={quickAddMealId ?? mealSlots[0]?.id ?? 1}
        mealSlots={mealSlots}
      />
      <EditEntryDialog
        open={editingEntry != null}
        onOpenChange={(open) => {
          if (!open) {
            setEditingEntry(null);
          }
        }}
        entry={editingEntry}
        mealSlots={mealSlots}
      />
      <DeleteEntryDialog
        open={deletingEntry != null}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingEntry(null);
          }
        }}
        entry={deletingEntry}
      />
      <CopyDialog
        open={copyInitial != null}
        onOpenChange={(open) => {
          if (!open) {
            setCopyInitial(null);
          }
        }}
        sourceDate={selectedDate}
        mealSlots={mealSlots}
        entries={entries}
        initialScope={copyInitial}
        onCopied={(count, targetDate) => {
          setNotice(
            `Копиране: ${count} ${count === 1 ? "запис" : "записа"} в ${formatDisplayDate(targetDate)}.`,
          );
        }}
      />
    </div>
  );
}
