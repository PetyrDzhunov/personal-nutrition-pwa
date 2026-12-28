import { addDays, format, parse, startOfWeek } from "date-fns";

const longDateFormatter = new Intl.DateTimeFormat("bg-BG", {
  weekday: "long",
  day: "numeric",
  month: "long",
});

export function formatLongDate(date: Date): string {
  const formatted = longDateFormatter.format(date);
  return formatted.charAt(0).toLocaleUpperCase("bg-BG") + formatted.slice(1);
}

export const WEEKDAYS_BG = ["Пон", "Вт", "Ср", "Чет", "Пет", "Съб", "Нед"] as const;

export function toIsoDate(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

export function parseIsoDate(value: string): Date {
  const parsed = parse(value, "yyyy-MM-dd", new Date());
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function todayIso(): string {
  return toIsoDate(new Date());
}

export function formatDisplayDate(iso: string): string {
  const date = parseIsoDate(iso);
  return format(date, "dd.MM.yyyy");
}

export function formatShortDate(date: Date): string {
  return format(date, "dd.MM");
}

export function shiftIsoDate(iso: string, days: number): string {
  return toIsoDate(addDays(parseIsoDate(iso), days));
}

export function startOfIsoWeek(iso: string): string {
  return toIsoDate(startOfWeek(parseIsoDate(iso), { weekStartsOn: 1 }));
}

export function weekDates(startIso: string): string[] {
  const start = parseIsoDate(startIso);
  return Array.from({ length: 7 }, (_, index) => toIsoDate(addDays(start, index)));
}

export function weekdayLabel(iso: string): string {
  return WEEKDAYS_BG[(parseIsoDate(iso).getDay() + 6) % 7] ?? "";
}

export function dayNumber(iso: string): string {
  return String(parseIsoDate(iso).getDate());
}

export function formatLongIso(iso: string): string {
  return formatLongDate(parseIsoDate(iso));
}
