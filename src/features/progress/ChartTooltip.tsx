import { cn } from "../../lib/cn";
import { formatDisplayDate } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";

export type ChartSeriesMeta = {
  dataKey: string;
  label: string;
  unit: string;
  color: string;
  decimals?: number;
};

type TooltipPayloadItem = {
  payload?: Record<string, unknown>;
};

export type ProgressChartTooltipProps = {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<TooltipPayloadItem>;
  series: ChartSeriesMeta[];
};

/**
 * Собствен tooltip: за ден без запис изрично показва „няма запис“,
 * вместо да крие серията или да показва 0.
 */
export function ProgressChartTooltip({
  active,
  payload,
  label,
  series,
}: ProgressChartTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }
  const datum = payload[0]?.payload ?? {};
  const rawDate =
    typeof datum.date === "string" ? datum.date : typeof label === "string" ? label : "";
  return (
    <div className="rounded-2xl border border-ink/10 bg-paper px-3 py-2 text-xs shadow-lg">
      <p className="mb-1.5 font-semibold text-ink">
        {rawDate ? formatDisplayDate(rawDate) : String(label ?? "")}
      </p>
      <ul className="space-y-1">
        {series.map((item) => {
          const rawValue = datum[item.dataKey];
          const value = typeof rawValue === "number" && Number.isFinite(rawValue) ? rawValue : null;
          return (
            <li key={item.dataKey} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-ink/70">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                {item.label}
              </span>
              <span
                className={cn(
                  "whitespace-nowrap font-semibold",
                  value == null ? "text-ink/45" : "text-ink",
                )}
              >
                {value == null
                  ? "няма запис"
                  : `${formatNutrient(value, item.decimals ?? 1)} ${item.unit}`}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
