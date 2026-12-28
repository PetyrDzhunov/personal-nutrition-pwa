import type { MeasurementType } from "../../db/models";
import { shiftIsoDate } from "../../lib/dates";
import { formatNutrient, round } from "../../lib/nutrition";

export type ChartPeriod = "7" | "30" | "all";

export const PERIOD_OPTIONS: ReadonlyArray<{ value: ChartPeriod; label: string }> = [
  { value: "7", label: "7 дни" },
  { value: "30", label: "30 дни" },
  { value: "all", label: "Всички" },
];

export function periodDays(period: ChartPeriod): number | null {
  if (period === "7") return 7;
  if (period === "30") return 30;
  return null;
}

export function formatSeriesLabel(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  return shiftIsoDate(value, 0) === value;
}

/**
 * Връща поредица от дни, завършваща на `endIso`, с дължина `days`.
 * Датите са във формат ГГГГ-ММ-ДД, възходящо подредени.
 */
export function buildDateRange(endIso: string, days: number): string[] {
  if (!isIsoDate(endIso) || !Number.isFinite(days) || days < 1) {
    return [];
  }
  const count = Math.floor(days);
  return Array.from({ length: count }, (_, index) => shiftIsoDate(endIso, index - (count - 1)));
}

/**
 * Връща всички дати от `startIso` до `endIso` включително (възходящо).
 */
export function buildDateRangeBetween(startIso: string, endIso: string): string[] {
  if (!isIsoDate(startIso) || !isIsoDate(endIso) || startIso > endIso) {
    return [];
  }
  const dates: string[] = [];
  let current = startIso;
  let guard = 0;
  while (current <= endIso && guard < 20_000) {
    dates.push(current);
    current = shiftIsoDate(current, 1);
    guard += 1;
  }
  return dates;
}

/**
 * Дати за графика: 7 дни, 30 дни или всички дни от най-ранния запис до крайната дата.
 */
export function buildPeriodDates(
  endIso: string,
  period: ChartPeriod,
  earliestIso?: string | null,
): string[] {
  if (period === "7") {
    return buildDateRange(endIso, 7);
  }
  if (period === "30") {
    return buildDateRange(endIso, 30);
  }
  if (!earliestIso) {
    return [];
  }
  return buildDateRangeBetween(earliestIso, endIso);
}

export type DailySeriesPoint<K extends string> = {
  date: string;
  label: string;
} & {
  [P in K]: number | null;
};

/**
 * Подрежда записите по дни в пълна поредица за периода.
 * Дните без запис получават `null` (не 0), за да не се рисуват като нулев прием.
 * Ако ред съществува със стойност 0, тя се пази като 0.
 */
export function buildDailySeries<K extends string, T extends { date: string }>(
  dates: readonly string[],
  rows: readonly T[],
  valueKey: K,
): DailySeriesPoint<K>[];
export function buildDailySeries<K extends string, T extends { date: string }>(
  dates: readonly string[],
  rows: readonly T[],
  valueKeys: readonly K[],
): DailySeriesPoint<K>[];
export function buildDailySeries<K extends string>(
  dates: readonly string[],
  rows: readonly { date: string }[],
  valueKeys: K | readonly K[],
): DailySeriesPoint<K>[] {
  const keys: readonly K[] = typeof valueKeys === "string" ? [valueKeys] : valueKeys;
  const rowsByDate = new Map<string, { date: string }>();
  for (const row of rows) {
    rowsByDate.set(row.date, row);
  }
  return dates.map((date) => {
    const row = rowsByDate.get(date);
    const values: Record<string, number | null> = {};
    for (const key of keys) {
      const raw = row ? (row as Record<string, unknown>)[key] : undefined;
      values[key] = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    }
    return {
      date,
      label: formatSeriesLabel(date),
      ...values,
    } as unknown as DailySeriesPoint<K>;
  });
}

export type DiaryNutritionEntry = {
  date: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
};

/**
 * Сумира калории и макроси по дни. Дните без записи изобщо не влизат в резултата,
 * така че после `buildDailySeries` да им сложи `null`.
 */
export function aggregateDiaryByDate(
  entries: readonly DiaryNutritionEntry[],
): DiaryNutritionEntry[] {
  const totals = new Map<string, DiaryNutritionEntry>();
  for (const entry of entries) {
    const current = totals.get(entry.date);
    if (current) {
      current.kcal += entry.kcal;
      current.protein_g += entry.protein_g;
      current.carbs_g += entry.carbs_g;
      current.fat_g += entry.fat_g;
    } else {
      totals.set(entry.date, {
        date: entry.date,
        kcal: entry.kcal,
        protein_g: entry.protein_g,
        carbs_g: entry.carbs_g,
        fat_g: entry.fat_g,
      });
    }
  }
  return [...totals.values()]
    .map((row) => ({
      date: row.date,
      kcal: round(row.kcal, 1),
      protein_g: round(row.protein_g, 1),
      carbs_g: round(row.carbs_g, 1),
      fat_g: round(row.fat_g, 1),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export type MeasurementValue = {
  date: string;
  type: MeasurementType;
  value_cm: number;
};

export type MeasurementSeriesPoint = {
  date: string;
  label: string;
} & Partial<Record<MeasurementType, number | null>>;

/**
 * Поредица за мерките: за всеки ден и всеки избран вид — стойност или `null`.
 */
export function buildMeasurementSeries(
  dates: readonly string[],
  measurements: readonly MeasurementValue[],
  types: readonly MeasurementType[],
): MeasurementSeriesPoint[] {
  const values = new Map<string, number>();
  for (const measurement of measurements) {
    values.set(`${measurement.date}|${measurement.type}`, measurement.value_cm);
  }
  return dates.map((date) => {
    const point: MeasurementSeriesPoint = { date, label: formatSeriesLabel(date) };
    for (const type of types) {
      const value = values.get(`${date}|${type}`);
      point[type] = typeof value === "number" && Number.isFinite(value) ? value : null;
    }
    return point;
  });
}

/**
 * Последна (най-късна по дата) стойност за всеки вид мярка.
 */
export function latestMeasurementByType<T extends MeasurementValue>(
  measurements: readonly T[],
): Partial<Record<MeasurementType, T>> {
  const latest: Partial<Record<MeasurementType, T>> = {};
  for (const measurement of measurements) {
    const current = latest[measurement.type];
    if (!current || measurement.date > current.date) {
      latest[measurement.type] = measurement;
    }
  }
  return latest;
}

/**
 * Най-ранната дата сред редовете (по избор само до `endIso`).
 */
export function earliestDate(rows: readonly { date: string }[], endIso?: string): string | null {
  let earliest: string | null = null;
  for (const row of rows) {
    if (endIso != null && row.date > endIso) {
      continue;
    }
    if (earliest == null || row.date < earliest) {
      earliest = row.date;
    }
  }
  return earliest;
}

export function formatSignedNumber(value: number, decimals = 1): string {
  const rounded = round(value, decimals);
  if (rounded === 0) {
    return "0";
  }
  return `${rounded > 0 ? "+" : "−"}${formatNutrient(Math.abs(rounded), decimals)}`;
}

export function toEditableNumber(value: number): string {
  return String(value).replace(".", ",");
}
