import { ArrowLeftRight, ChevronRight, Copy, Pencil, Plus, Trash } from "lucide-react";
import type { ReactNode } from "react";
import { Badge, Button, Panel, ProgressBar } from "../../components/ui";
import type { MealPlanItemRow } from "../../db/models";
import { cn } from "../../lib/cn";
import { formatDisplayDate, todayIso, weekdayLabel } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";
import type { PlannerDayView, PlannerItemView, PlannerMealView } from "./calculations";

function formatServings(servings: number): string {
  return `${formatNutrient(servings, 2)} порц.`;
}

function IconButton({
  label,
  onClick,
  children,
  tone = "neutral",
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  tone?: "neutral" | "danger";
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
        tone === "danger"
          ? "text-ink/50 hover:bg-coral/10 hover:text-coral"
          : "text-ink/55 hover:bg-ink/5 hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

function ItemCard({
  view,
  onEdit,
  onSwap,
  onDelete,
}: {
  view: PlannerItemView;
  onEdit: (item: MealPlanItemRow) => void;
  onSwap: (item: MealPlanItemRow) => void;
  onDelete: (item: MealPlanItemRow) => void;
}) {
  const { item, name, kind, hasNutrition, nutrients } = view;
  return (
    <article className="rounded-2xl border border-ink/10 bg-white/65 p-2.5">
      <p className="break-words text-sm font-semibold leading-5">{name}</p>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {kind === "manual" ? (
          <Badge tone="neutral">Ръчен запис</Badge>
        ) : (
          <span className="text-[0.7rem] font-semibold text-ink/50">
            {formatServings(item.servings)}
          </span>
        )}
        {kind === "saved_meal" ? <Badge tone="neutral">Ястие</Badge> : null}
      </div>
      {hasNutrition ? (
        <p className="mt-1.5 text-xs leading-5 text-ink/70">
          <span className="font-bold text-ink">{formatNutrient(nutrients.kcal, 0)} kcal</span>
          <span className="block">
            Б {formatNutrient(nutrients.protein_g, 1)} · В {formatNutrient(nutrients.carbs_g, 1)} ·
            М {formatNutrient(nutrients.fat_g, 1)} г
          </span>
        </p>
      ) : (
        <p className="mt-1.5 text-xs leading-5 text-ink/45">Без хранителни стойности</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-0.5">
        <IconButton label={`Редактирай ${name}`} onClick={() => onEdit(item)}>
          <Pencil className="size-4" aria-hidden="true" />
        </IconButton>
        <IconButton label={`Размени ${name} с друг елемент`} onClick={() => onSwap(item)}>
          <ArrowLeftRight className="size-4" aria-hidden="true" />
        </IconButton>
        <IconButton
          label={`Премахни ${name} от плана`}
          onClick={() => onDelete(item)}
          tone="danger"
        >
          <Trash className="size-4" aria-hidden="true" />
        </IconButton>
      </div>
    </article>
  );
}

function MealBlock({
  meal,
  date,
  onAdd,
  onEdit,
  onSwap,
  onDelete,
}: {
  meal: PlannerMealView;
  date: string;
  onAdd: (date: string, mealId?: number) => void;
  onEdit: (item: MealPlanItemRow) => void;
  onSwap: (item: MealPlanItemRow) => void;
  onDelete: (item: MealPlanItemRow) => void;
}) {
  return (
    <div className="rounded-2xl bg-canvas/55 p-2">
      <h3 className="px-1 text-[0.68rem] font-bold uppercase tracking-[0.1em] text-ink/50">
        {meal.slot.name}
      </h3>
      <div className="mt-1.5 flex flex-col gap-1.5">
        {meal.items.map((view) => (
          <ItemCard
            key={view.item.id}
            view={view}
            onEdit={onEdit}
            onSwap={onSwap}
            onDelete={onDelete}
          />
        ))}
        <button
          type="button"
          onClick={() => onAdd(date, meal.slot.id)}
          aria-label={`Добави в ${meal.slot.name} на ${formatDisplayDate(date)}`}
          className="inline-flex min-h-11 items-center justify-center gap-1 rounded-2xl border border-dashed border-ink/15 px-2 text-xs font-bold text-ink/55 transition hover:border-forest/35 hover:bg-white/60 hover:text-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Добави
        </button>
      </div>
    </div>
  );
}

function DayHeader({
  day,
  selected,
  onSelectDate,
  onCopyDay,
}: {
  day: PlannerDayView;
  selected: boolean;
  onSelectDate: (date: string) => void;
  onCopyDay: (date: string) => void;
}) {
  const isToday = day.date === todayIso();
  const remainingKcal = day.remaining?.kcal ?? null;
  return (
    <div className="flex items-start justify-between gap-1">
      <button
        type="button"
        onClick={() => onSelectDate(day.date)}
        aria-pressed={selected}
        aria-label={`Избери ${formatDisplayDate(day.date)}`}
        className={cn(
          "min-h-11 min-w-0 flex-1 rounded-2xl px-1.5 py-1 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
          selected ? "bg-forest/5" : "hover:bg-ink/5",
        )}
      >
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-coral">
            {weekdayLabel(day.date)}
          </span>
          {isToday ? <Badge tone="sun">Днес</Badge> : null}
        </span>
        <span className="mt-0.5 block text-sm font-bold leading-5">
          {formatDisplayDate(day.date)}
        </span>
        {day.itemCount === 0 ? (
          <span className="mt-1 block text-xs text-ink/45">Няма план</span>
        ) : (
          <>
            <span className="mt-1 block text-xs font-semibold text-ink/70">
              {formatNutrient(day.totals.kcal, 0)}
              {day.goal ? ` / ${formatNutrient(day.goal.calories, 0)}` : ""} kcal
            </span>
            <span className="mt-0.5 block text-[0.68rem] leading-4 text-ink/50">
              Б {formatNutrient(day.totals.protein_g, 1)} · В{" "}
              {formatNutrient(day.totals.carbs_g, 1)} · М {formatNutrient(day.totals.fat_g, 1)} · Ф{" "}
              {formatNutrient(day.totals.fiber_g, 1)} г
            </span>
            {remainingKcal != null ? (
              <span
                className={cn(
                  "mt-0.5 block text-[0.68rem] font-semibold leading-4",
                  remainingKcal < 0 ? "text-coral" : "text-forest",
                )}
              >
                {remainingKcal < 0
                  ? `Над целта с ${formatNutrient(Math.abs(remainingKcal), 0)} kcal`
                  : `Остават ${formatNutrient(remainingKcal, 0)} kcal`}
              </span>
            ) : null}
          </>
        )}
      </button>
      <IconButton
        label={`Копирай деня ${formatDisplayDate(day.date)}`}
        onClick={() => onCopyDay(day.date)}
      >
        <Copy className="size-4" aria-hidden="true" />
      </IconButton>
    </div>
  );
}

function DaySummary({ day }: { day: PlannerDayView }) {
  const over = day.remaining != null && day.remaining.kcal < 0;
  return (
    <div className="mt-3 rounded-2xl border border-ink/10 bg-white/50 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-ink/45">Дневни сборове</p>
        {day.goal ? (
          <Badge tone={over ? "coral" : "forest"}>{over ? "Над целта" : "Спрямо целта"}</Badge>
        ) : (
          <Badge tone="neutral">Няма активна цел</Badge>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 text-sm sm:grid-cols-5">
        <div>
          <dt className="text-[0.68rem] font-bold uppercase tracking-[0.1em] text-ink/45">
            Калории
          </dt>
          <dd className="mt-0.5 font-semibold">
            {formatNutrient(day.totals.kcal, 0)}
            {day.goal ? ` / ${formatNutrient(day.goal.calories, 0)}` : ""} kcal
          </dd>
        </div>
        <div>
          <dt className="text-[0.68rem] font-bold uppercase tracking-[0.1em] text-ink/45">
            Протеин
          </dt>
          <dd className="mt-0.5 font-semibold">
            {formatNutrient(day.totals.protein_g, 1)}
            {day.goal ? ` / ${formatNutrient(day.goal.protein_g, 0)}` : ""} г
          </dd>
        </div>
        <div>
          <dt className="text-[0.68rem] font-bold uppercase tracking-[0.1em] text-ink/45">
            Въглехидрати
          </dt>
          <dd className="mt-0.5 font-semibold">
            {formatNutrient(day.totals.carbs_g, 1)}
            {day.goal ? ` / ${formatNutrient(day.goal.carbs_g, 0)}` : ""} г
          </dd>
        </div>
        <div>
          <dt className="text-[0.68rem] font-bold uppercase tracking-[0.1em] text-ink/45">
            Мазнини
          </dt>
          <dd className="mt-0.5 font-semibold">
            {formatNutrient(day.totals.fat_g, 1)}
            {day.goal ? ` / ${formatNutrient(day.goal.fat_g, 0)}` : ""} г
          </dd>
        </div>
        <div>
          <dt className="text-[0.68rem] font-bold uppercase tracking-[0.1em] text-ink/45">Фибри</dt>
          <dd className="mt-0.5 font-semibold">{formatNutrient(day.totals.fiber_g, 1)} г</dd>
        </div>
      </dl>
      {day.goal && day.remaining ? (
        <div className="mt-3 space-y-1.5">
          <ProgressBar value={Math.max(0, day.totals.kcal)} max={day.goal.calories} />
          <p
            className={cn(
              "text-xs font-semibold",
              day.remaining.kcal < 0 ? "text-coral" : "text-forest",
            )}
          >
            {day.remaining.kcal < 0
              ? `Над целта с ${formatNutrient(Math.abs(day.remaining.kcal), 0)} kcal`
              : `Остават ${formatNutrient(day.remaining.kcal, 0)} kcal`}
          </p>
        </div>
      ) : null}
      {day.itemCount === 0 ? (
        <p className="mt-2 text-xs leading-5 text-ink/45">
          За този ден няма план. Добави рецепта, запазено ястие или ръчен запис.
        </p>
      ) : null}
    </div>
  );
}

function DayPanel({
  day,
  onAdd,
  onEdit,
  onSwap,
  onDelete,
  onCopyDay,
}: {
  day: PlannerDayView;
  onAdd: (date: string, mealId?: number) => void;
  onEdit: (item: MealPlanItemRow) => void;
  onSwap: (item: MealPlanItemRow) => void;
  onDelete: (item: MealPlanItemRow) => void;
  onCopyDay: (date: string) => void;
}) {
  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">Избран ден</p>
      <h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">
        {weekdayLabel(day.date)}, {formatDisplayDate(day.date)}
      </h2>
      <DaySummary day={day} />
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {day.meals.map((meal) => (
          <MealBlock
            key={meal.slot.id}
            meal={meal}
            date={day.date}
            onAdd={onAdd}
            onEdit={onEdit}
            onSwap={onSwap}
            onDelete={onDelete}
          />
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => onAdd(day.date)}>
          <Plus className="size-4" aria-hidden="true" />
          Добави елемент
        </Button>
        <Button variant="secondary" onClick={() => onCopyDay(day.date)}>
          <Copy className="size-4" aria-hidden="true" />
          Копирай деня
        </Button>
      </div>
    </div>
  );
}

export function WeekBoard({
  days,
  selectedDate,
  onSelectDate,
  onAdd,
  onEdit,
  onSwap,
  onDelete,
  onCopyDay,
}: {
  days: readonly PlannerDayView[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onAdd: (date: string, mealId?: number) => void;
  onEdit: (item: MealPlanItemRow) => void;
  onSwap: (item: MealPlanItemRow) => void;
  onDelete: (item: MealPlanItemRow) => void;
  onCopyDay: (date: string) => void;
}) {
  const selectedDay = days.find((day) => day.date === selectedDate) ?? days[0];
  const sharedProps = { onAdd, onEdit, onSwap, onDelete, onCopyDay };

  return (
    <div className="mb-6">
      <Panel className="xl:hidden">
        <fieldset className="min-w-0 border-0 p-0">
          <legend className="sr-only">Дни от седмицата</legend>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-2">
            {days.map((day) => {
              const selected = day.date === selectedDate;
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => onSelectDate(day.date)}
                  aria-pressed={selected}
                  className={cn(
                    "flex min-h-14 min-w-[6.4rem] shrink-0 flex-col items-center justify-center rounded-2xl border px-2 py-1.5 text-center transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
                    selected
                      ? "border-ink bg-ink text-paper"
                      : "border-ink/10 bg-white/50 text-ink hover:bg-white/80",
                  )}
                >
                  <span className="text-[0.68rem] font-bold uppercase tracking-[0.12em]">
                    {weekdayLabel(day.date)}
                  </span>
                  <span className="mt-0.5 text-xs font-semibold">
                    {formatDisplayDate(day.date)}
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 text-[0.65rem]",
                      selected ? "text-paper/65" : "text-ink/45",
                    )}
                  >
                    {day.itemCount === 0
                      ? "няма план"
                      : `${formatNutrient(day.totals.kcal, 0)} kcal`}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
        {selectedDay ? (
          <DayPanel day={selectedDay} {...sharedProps} />
        ) : (
          <p className="text-sm text-ink/55">Няма дни за показване.</p>
        )}
      </Panel>

      <Panel className="hidden xl:block">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-semibold">Седмична решетка</h2>
          <p className="flex items-center gap-1 text-xs text-ink/45">
            <ChevronRight className="size-3.5" aria-hidden="true" />
            Избери ден, за да видиш предложенията за него по-долу
          </p>
        </div>
        <div className="grid grid-cols-7 gap-2">
          {days.map((day) => {
            const selected = day.date === selectedDate;
            return (
              <div
                key={day.date}
                className={cn(
                  "flex min-w-0 flex-col rounded-3xl border bg-white/35 p-2",
                  selected ? "border-forest/50 ring-2 ring-forest/15" : "border-ink/10",
                )}
              >
                <DayHeader
                  day={day}
                  selected={selected}
                  onSelectDate={onSelectDate}
                  onCopyDay={onCopyDay}
                />
                <div className="mt-2 flex flex-1 flex-col gap-2">
                  {day.meals.map((meal) => (
                    <MealBlock
                      key={meal.slot.id}
                      meal={meal}
                      date={day.date}
                      onAdd={onAdd}
                      onEdit={onEdit}
                      onSwap={onSwap}
                      onDelete={onDelete}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}
