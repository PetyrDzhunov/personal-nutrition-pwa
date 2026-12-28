import { describe, expect, it } from "vitest";
import {
  aggregateDiaryByDate,
  buildDailySeries,
  buildDateRange,
  buildDateRangeBetween,
  buildMeasurementSeries,
  buildPeriodDates,
  earliestDate,
  formatSignedNumber,
  isIsoDate,
  latestMeasurementByType,
  type MeasurementValue,
  PERIOD_OPTIONS,
  toEditableNumber,
} from "./series";

const DATES = ["2026-01-01", "2026-01-02", "2026-01-03"];

describe("buildDailySeries", () => {
  it("връща null за дните без запис, а не 0", () => {
    const points = buildDailySeries(DATES, [{ date: "2026-01-01", weight_kg: 80.4 }], "weight_kg");

    expect(points).toHaveLength(3);
    expect(points[0]).toMatchObject({ date: "2026-01-01", label: "01.01", weight_kg: 80.4 });
    expect(points[1]?.weight_kg).toBeNull();
    expect(points[2]?.weight_kg).toBeNull();
  });

  it("пази явна нулева стойност, когато редът съществува", () => {
    const points = buildDailySeries(DATES, [{ date: "2026-01-02", amount_ml: 0 }], "amount_ml");

    expect(points[1]?.amount_ml).toBe(0);
    expect(points[0]?.amount_ml).toBeNull();
  });

  it("подрежда многоключова серия и оставя празните дни null за всички ключове", () => {
    const rows = aggregateDiaryByDate([
      { date: "2026-01-01", kcal: 500, protein_g: 30, carbs_g: 50, fat_g: 20 },
      { date: "2026-01-01", kcal: 300, protein_g: 20, carbs_g: 30, fat_g: 10 },
      { date: "2026-01-03", kcal: 1200, protein_g: 80, carbs_g: 120, fat_g: 40 },
    ]);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      date: "2026-01-01",
      kcal: 800,
      protein_g: 50,
      carbs_g: 80,
      fat_g: 30,
    });

    const points = buildDailySeries(DATES, rows, ["kcal", "protein_g", "carbs_g", "fat_g"]);
    expect(points[0]).toMatchObject({ kcal: 800, protein_g: 50, carbs_g: 80, fat_g: 30 });
    expect(points[1]).toMatchObject({ kcal: null, protein_g: null, carbs_g: null, fat_g: null });
    expect(points[2]).toMatchObject({ kcal: 1200 });
  });
});

describe("периоди", () => {
  it("генерира 7 дни, завършващи на избраната дата", () => {
    const dates = buildDateRange("2026-01-31", 7);
    expect(dates).toHaveLength(7);
    expect(dates[0]).toBe("2026-01-25");
    expect(dates[6]).toBe("2026-01-31");
    expect(buildPeriodDates("2026-01-31", "7")).toEqual(dates);
  });

  it("генерира 30 дни, завършващи на избраната дата", () => {
    const dates = buildDateRange("2026-03-02", 30);
    expect(dates).toHaveLength(30);
    expect(dates[0]).toBe("2026-02-01");
    expect(dates[29]).toBe("2026-03-02");
    expect(buildPeriodDates("2026-03-02", "30")).toEqual(dates);
  });

  it("„Всички“ започва от най-ранната дата до крайната", () => {
    expect(buildPeriodDates("2026-01-10", "all", "2026-01-05")).toEqual([
      "2026-01-05",
      "2026-01-06",
      "2026-01-07",
      "2026-01-08",
      "2026-01-09",
      "2026-01-10",
    ]);
    expect(buildPeriodDates("2026-01-10", "all", null)).toEqual([]);
    expect(buildPeriodDates("2026-01-10", "all", "2026-01-20")).toEqual([]);
  });

  it("поддържа месечни граници и празен/обратен диапазон", () => {
    expect(buildDateRangeBetween("2026-02-27", "2026-03-02")).toEqual([
      "2026-02-27",
      "2026-02-28",
      "2026-03-01",
      "2026-03-02",
    ]);
    expect(buildDateRangeBetween("2026-03-02", "2026-03-01")).toEqual([]);
    expect(buildDateRange("2026-01-31", 0)).toEqual([]);
  });

  it("има бутони за 7 дни, 30 дни и Всички", () => {
    expect(PERIOD_OPTIONS.map((option) => option.label)).toEqual(["7 дни", "30 дни", "Всички"]);
  });
});

describe("валидация на дати", () => {
  it("приема валидни ISO дати и отхвърля невалидни", () => {
    expect(isIsoDate("2026-01-31")).toBe(true);
    expect(isIsoDate("2026-02-31")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("31.01.2026")).toBe(false);
    expect(isIsoDate("")).toBe(false);
  });

  it("датите за редакция използват българска десетична запетая", () => {
    expect(toEditableNumber(72.5)).toBe("72,5");
    expect(toEditableNumber(80)).toBe("80");
  });
});

describe("мерки", () => {
  const measurements: MeasurementValue[] = [
    { date: "2026-01-01", type: "waist", value_cm: 80 },
    { date: "2026-01-03", type: "waist", value_cm: 79 },
    { date: "2026-01-02", type: "hips", value_cm: 95 },
  ];

  it("оставя null за липсващите комбинации ден/вид", () => {
    const points = buildMeasurementSeries(DATES, measurements, ["waist", "hips"]);
    expect(points[0]).toMatchObject({ date: "2026-01-01", waist: 80, hips: null });
    expect(points[1]).toMatchObject({ date: "2026-01-02", waist: null, hips: 95 });
    expect(points[2]).toMatchObject({ date: "2026-01-03", waist: 79, hips: null });
  });

  it("намира последната стойност за всеки вид", () => {
    const latest = latestMeasurementByType(measurements);
    expect(latest.waist?.value_cm).toBe(79);
    expect(latest.hips?.value_cm).toBe(95);
    expect(latest.chest).toBeUndefined();
  });
});

describe("помощни функции", () => {
  it("връща най-ранната дата до крайната", () => {
    const rows = [{ date: "2026-01-05" }, { date: "2026-01-02" }, { date: "2026-02-01" }];
    expect(earliestDate(rows, "2026-01-31")).toBe("2026-01-02");
    expect(earliestDate([])).toBeNull();
  });

  it("форматира разлика със знак", () => {
    expect(formatSignedNumber(0.4)).toBe("+0,4");
    expect(formatSignedNumber(-0.5)).toBe("−0,5");
    expect(formatSignedNumber(0)).toBe("0");
    expect(formatSignedNumber(0.04)).toBe("0");
  });
});
