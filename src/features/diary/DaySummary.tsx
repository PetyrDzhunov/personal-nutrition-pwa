import { Alert, Badge, Panel, ProgressBar } from "../../components/ui";
import type { GoalsRow } from "../../db/models";
import { formatNutrient, round } from "../../lib/nutrition";
import { type DayTotals, formatAmount } from "./logic";

type DaySummaryProps = {
  totals: DayTotals;
  goal: GoalsRow | null;
  goalLoading: boolean;
  goalError: boolean;
};

function remainderText(value: number, goal: number, unit: string, decimals: number): string {
  const difference = round(goal - value, 1);
  if (difference >= 0) {
    return `Остават ${formatNutrient(difference, decimals)} ${unit}`;
  }
  return `Над целта с ${formatNutrient(Math.abs(difference), decimals)} ${unit}`;
}

function percentOf(value: number, goal: number): number {
  if (goal <= 0) {
    return 0;
  }
  return Math.round((value / goal) * 100);
}

export function DaySummary({ totals, goal, goalLoading, goalError }: DaySummaryProps) {
  const macroRows = [
    { key: "protein_g", label: "Протеин" },
    { key: "carbs_g", label: "Въглехидрати" },
    { key: "fat_g", label: "Мазнини" },
  ] as const;

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-coral">
            Дневна равносметка
          </p>
          <h2 className="mt-2 font-display text-2xl font-semibold sm:text-3xl">
            Калории и макроси
          </h2>
        </div>
        {goal ? (
          <p className="rounded-full bg-forest/8 px-3.5 py-2 text-xs font-semibold text-forest">
            {remainderText(totals.kcal, goal.calories, "kcal", 0)}
          </p>
        ) : null}
      </div>

      <div className="mt-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-ink/45">Калории</p>
            <p className="mt-1 font-display text-3xl font-semibold leading-none sm:text-4xl">
              {formatNutrient(totals.kcal, 0)}
              <span className="ml-1.5 font-sans text-sm font-semibold text-ink/45">
                / {goal ? formatNutrient(goal.calories, 0) : "—"} kcal
              </span>
            </p>
          </div>
          {goal ? (
            <Badge tone={totals.kcal > goal.calories ? "coral" : "forest"}>
              {percentOf(totals.kcal, goal.calories)}%
            </Badge>
          ) : null}
        </div>
        {goal ? (
          <div className="mt-3">
            <ProgressBar value={totals.kcal} max={goal.calories} />
          </div>
        ) : null}
      </div>

      {!goal && !goalLoading && !goalError ? (
        <div className="mt-4">
          <Alert tone="info">
            Няма зададена цел за тази дата. Задай калории и макроси в „Настройки → Профил и цели“,
            за да виждаш прогрес и остатък.
          </Alert>
        </div>
      ) : null}
      {!goal && goalLoading ? (
        <p className="mt-4 text-sm text-ink/55">Зареждане на целта…</p>
      ) : null}
      {!goal && !goalLoading && goalError ? (
        <div className="mt-4">
          <Alert tone="warning">Целта не можа да се зареди. Опитай да презаредиш деня.</Alert>
        </div>
      ) : null}

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {macroRows.map((row) => {
          const value = totals[row.key];
          const target = goal ? goal[row.key] : null;
          return (
            <div key={row.key} className="rounded-2xl border border-ink/10 bg-white/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                  {row.label}
                </p>
                {target != null ? (
                  <Badge tone={value > target ? "coral" : "neutral"}>
                    {percentOf(value, target)}%
                  </Badge>
                ) : null}
              </div>
              <p className="mt-1.5 font-display text-2xl font-semibold leading-none">
                {formatNutrient(value, 1)}
                <span className="ml-1 font-sans text-xs font-semibold text-ink/45">
                  / {target != null ? formatNutrient(target, 1) : "—"} г
                </span>
              </p>
              {target != null ? (
                <>
                  <div className="mt-3">
                    <ProgressBar value={value} max={target} />
                  </div>
                  <p className="mt-2 text-xs text-ink/45">{remainderText(value, target, "г", 1)}</p>
                </>
              ) : null}
            </div>
          );
        })}
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-ink/10 bg-white/50 p-3">
          <dt className="text-[0.65rem] font-bold uppercase tracking-[0.1em] text-ink/45">Фибри</dt>
          <dd className="mt-1 font-display text-xl font-semibold leading-none">
            {formatAmount(totals.fiber_g, 1, "г")}
          </dd>
        </div>
        <div className="rounded-2xl border border-ink/10 bg-white/50 p-3">
          <dt className="text-[0.65rem] font-bold uppercase tracking-[0.1em] text-ink/45">
            Захари
          </dt>
          <dd className="mt-1 font-display text-xl font-semibold leading-none">
            {formatAmount(totals.sugars_g, 1, "г")}
          </dd>
        </div>
        <div className="rounded-2xl border border-ink/10 bg-white/50 p-3">
          <dt className="text-[0.65rem] font-bold uppercase tracking-[0.1em] text-ink/45">
            Натрий
          </dt>
          <dd className="mt-1 font-display text-xl font-semibold leading-none">
            {formatAmount(totals.sodium_mg, 1, "мг")}
          </dd>
        </div>
      </dl>
    </Panel>
  );
}
