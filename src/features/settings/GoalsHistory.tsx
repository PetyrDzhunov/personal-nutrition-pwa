import { EmptyState, Panel } from "../../components/ui";
import { useDbData } from "../../db/hooks";
import type { GoalsRow } from "../../db/models";
import { formatDisplayDate, todayIso } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";

export function GoalsHistory() {
  const today = todayIso();
  const {
    data: goals = [],
    isLoading,
    isError,
  } = useDbData<GoalsRow>(
    ["goals", "history"],
    "SELECT * FROM goals ORDER BY effective_from DESC, id DESC",
  );
  const activeGoal = goals.find((goal) => goal.effective_from <= today);

  return (
    <Panel>
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">История</p>
        <h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">Цели във времето</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-ink/55">
          Активната цел за днес е последната с дата до днес. Промяна днес обновява днешния запис, а
          миналите дати остават непроменени.
        </p>
      </div>

      {isLoading ? (
        <p className="mt-4 text-sm text-ink/55">Зареждам историята на целите…</p>
      ) : isError ? (
        <p className="mt-4 text-sm font-semibold text-coral">
          Историята на целите не можа да се зареди.
        </p>
      ) : goals.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="Още няма записани цели"
            description="Първата запазена цел ще се появи тук с дата, калории и макроси."
          />
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-ink/8">
          {goals.map((goal) => (
            <li
              key={goal.id}
              className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
                  {formatDisplayDate(goal.effective_from)}
                  {activeGoal?.id === goal.id ? (
                    <span className="rounded-full bg-forest/10 px-2.5 py-1 text-[0.68rem] font-bold uppercase tracking-[0.08em] text-forest">
                      Активна
                    </span>
                  ) : null}
                  {goal.effective_from > today ? (
                    <span className="rounded-full bg-sun/25 px-2.5 py-1 text-[0.68rem] font-bold uppercase tracking-[0.08em] text-ink">
                      Бъдеща
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-xs leading-5 text-ink/50">
                  Протеин {formatNutrient(goal.protein_g, 1)} г · Въглехидрати{" "}
                  {formatNutrient(goal.carbs_g, 1)} г · Мазнини {formatNutrient(goal.fat_g, 1)} г
                </p>
              </div>
              <p className="shrink-0 text-sm font-semibold text-ink/70">
                {formatNutrient(goal.calories)} kcal
              </p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
