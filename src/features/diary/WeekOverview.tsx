import { Panel } from "../../components/ui";
import { cn } from "../../lib/cn";
import { formatDisplayDate, weekdayLabel } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";
import { type DayAggregate, formatAmount } from "./logic";

type WeekOverviewProps = {
  days: DayAggregate[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
};

export function WeekOverview({ days, selectedDate, onSelectDate }: WeekOverviewProps) {
  return (
    <Panel>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-coral">
            Седмичен преглед
          </p>
          <h2 className="mt-2 font-display text-2xl font-semibold sm:text-3xl">
            Седмицата накратко
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink/55">
            7 дни около избраната дата (понеделник–неделя). Избери ден от първата колона, за да го
            отвориш.
          </p>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto pb-1">
        <table className="w-full min-w-[620px] border-separate border-spacing-0 text-sm">
          <caption className="sr-only">
            Седмично обобщение по дни: калории, протеин, въглехидрати, мазнини и фибри
          </caption>
          <thead>
            <tr className="text-left text-[0.68rem] font-bold uppercase tracking-[0.1em] text-ink/45">
              <th scope="col" className="px-2 py-2">
                Ден
              </th>
              <th scope="col" className="px-2 py-2">
                kcal
              </th>
              <th scope="col" className="px-2 py-2">
                Протеин
              </th>
              <th scope="col" className="px-2 py-2">
                Въглехидрати
              </th>
              <th scope="col" className="px-2 py-2">
                Мазнини
              </th>
              <th scope="col" className="px-2 py-2">
                Фибри
              </th>
            </tr>
          </thead>
          <tbody>
            {days.map((day) => {
              const isSelected = day.date === selectedDate;
              return (
                <tr key={day.date} className={cn(isSelected && "bg-forest/5")}>
                  <th scope="row" className="p-1 text-left font-normal">
                    <button
                      type="button"
                      onClick={() => onSelectDate(day.date)}
                      aria-current={isSelected ? "date" : undefined}
                      aria-label={`Отвори ${formatDisplayDate(day.date)}, ${weekdayLabel(day.date)}`}
                      className={cn(
                        "min-h-11 w-full rounded-xl px-3 py-2 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
                        isSelected ? "bg-ink text-paper" : "bg-white/50 text-ink hover:bg-ink/5",
                      )}
                    >
                      <span className="block font-bold leading-tight">
                        {weekdayLabel(day.date)}
                      </span>
                      <span
                        className={cn(
                          "mt-0.5 block text-xs",
                          isSelected ? "text-paper/70" : "text-ink/45",
                        )}
                      >
                        {formatDisplayDate(day.date)}
                      </span>
                    </button>
                  </th>
                  {day.hasEntries ? (
                    <>
                      <td className="px-2 py-2 font-semibold">
                        {formatNutrient(day.totals.kcal, 0)}
                      </td>
                      <td className="px-2 py-2">{formatAmount(day.totals.protein_g, 1, "г")}</td>
                      <td className="px-2 py-2">{formatAmount(day.totals.carbs_g, 1, "г")}</td>
                      <td className="px-2 py-2">{formatAmount(day.totals.fat_g, 1, "г")}</td>
                      <td className="px-2 py-2">{formatAmount(day.totals.fiber_g, 1, "г")}</td>
                    </>
                  ) : (
                    <td colSpan={5} className="px-2 py-2 text-ink/45">
                      няма запис
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
