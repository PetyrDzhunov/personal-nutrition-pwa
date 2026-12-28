import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Alert, Badge, Button, EmptyState, Field, Input, Panel } from "../../components/ui";
import { useDbData } from "../../db/hooks";
import {
  type GoalsRow,
  MEASUREMENT_LABELS,
  type MeasurementRow,
  type MeasurementType,
  type ProfileRow,
  type WaterLogRow,
  type WeightRow,
} from "../../db/models";
import { formatDisplayDate, shiftIsoDate, todayIso } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";
import { type ChartSeriesMeta, ProgressChartTooltip } from "./ChartTooltip";
import {
  CHART_COLORS,
  DEFAULT_WATER_GOAL_ML,
  MEASUREMENT_COLORS,
  MEASUREMENT_TYPES,
} from "./constants";
import { ProgressError, ProgressLoading } from "./ProgressStates";
import {
  ACTIVE_GOAL_SQL,
  DIARY_RANGE_SQL,
  DIARY_UNTIL_SQL,
  type DiaryNutritionRow,
  MEASUREMENTS_SQL,
  progressKeys,
  WATER_SQL,
  WEIGHTS_SQL,
} from "./queries";
import {
  aggregateDiaryByDate,
  buildDailySeries,
  buildMeasurementSeries,
  buildPeriodDates,
  type ChartPeriod,
  earliestDate,
  isIsoDate,
  PERIOD_OPTIONS,
  periodDays,
} from "./series";

export type ChartsTabProps = {
  profile: ProfileRow | null;
  period: ChartPeriod;
  onPeriodChange: (period: ChartPeriod) => void;
  endDate: string;
  onEndDateChange: (value: string) => void;
};

const AXIS_TICK = { fontSize: 11, fill: CHART_COLORS.axis };
const LEGEND_STYLE = { fontSize: 12, paddingTop: 8 };
const CHART_MARGIN = { top: 8, right: 16, left: 0, bottom: 0 };

const WEIGHT_TOOLTIP_SERIES: ChartSeriesMeta[] = [
  { dataKey: "weight_kg", label: "Тегло", unit: "кг", color: CHART_COLORS.weight, decimals: 1 },
];
const KCAL_TOOLTIP_SERIES: ChartSeriesMeta[] = [
  { dataKey: "kcal", label: "Калории", unit: "kcal", color: CHART_COLORS.kcal, decimals: 0 },
];
const MACRO_TOOLTIP_SERIES: ChartSeriesMeta[] = [
  {
    dataKey: "protein_g",
    label: "Протеин",
    unit: "г",
    color: CHART_COLORS.protein,
    decimals: 1,
  },
  {
    dataKey: "carbs_g",
    label: "Въглехидрати",
    unit: "г",
    color: CHART_COLORS.carbs,
    decimals: 1,
  },
  { dataKey: "fat_g", label: "Мазнини", unit: "г", color: CHART_COLORS.fat, decimals: 1 },
];
const WATER_TOOLTIP_SERIES: ChartSeriesMeta[] = [
  { dataKey: "amount_ml", label: "Вода", unit: "мл", color: CHART_COLORS.water, decimals: 0 },
];

function formatAxisDate(value: string | number): string {
  return formatDisplayDate(String(value));
}

function DateXAxis() {
  return (
    <XAxis
      dataKey="date"
      tickFormatter={formatAxisDate}
      tick={AXIS_TICK}
      tickLine={false}
      axisLine={false}
      minTickGap={24}
    />
  );
}

function ValueYAxis({
  nonNegative = false,
  width = 44,
}: {
  nonNegative?: boolean;
  width?: number;
}) {
  return (
    <YAxis
      width={width}
      tick={AXIS_TICK}
      tickLine={false}
      axisLine={false}
      allowDecimals={!nonNegative}
      domain={nonNegative ? [0, "auto"] : ["auto", "auto"]}
    />
  );
}

function ChartPanel({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <Panel className="min-w-0">
      <h2 className="font-display text-2xl font-semibold">{title}</h2>
      {description ? (
        <p className="mt-2 max-w-2xl text-sm leading-6 text-ink/55">{description}</p>
      ) : null}
      <div className="mt-4">{children}</div>
    </Panel>
  );
}

function targetWeightLabel(value: number): string {
  return `Цел: ${formatNutrient(value, 1)} кг`;
}

export function ChartsTab({
  profile,
  period,
  onPeriodChange,
  endDate,
  onEndDateChange,
}: ChartsTabProps) {
  const today = todayIso();
  const endValid = isIsoDate(endDate);
  const endIso = endValid ? endDate : today;
  const days = periodDays(period);
  const rangeStart = days != null ? shiftIsoDate(endIso, -(days - 1)) : null;

  const weightsQuery = useDbData<WeightRow>(progressKeys.weights, WEIGHTS_SQL);
  const measurementsQuery = useDbData<MeasurementRow>(progressKeys.measurements, MEASUREMENTS_SQL);
  const waterQuery = useDbData<WaterLogRow>(progressKeys.water, WATER_SQL);
  const goalQuery = useDbData<GoalsRow>(progressKeys.activeGoal(today), ACTIVE_GOAL_SQL, [today]);
  const diaryQuery = useDbData<DiaryNutritionRow>(
    progressKeys.diary(rangeStart ?? "all", endIso),
    rangeStart ? DIARY_RANGE_SQL : DIARY_UNTIL_SQL,
    rangeStart ? [rangeStart, endIso] : [endIso],
    endValid,
  );

  const periodPanel = (
    <Panel>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-semibold">Период и дата</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-ink/55">
            Избери крайна дата и период. Празните дни се показват като „няма запис“, не като нула.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label="Крайна дата" htmlFor="charts-end-date" className="w-44">
            <Input
              id="charts-end-date"
              type="date"
              value={endDate}
              onChange={(event) => onEndDateChange(event.target.value)}
            />
          </Field>
          <fieldset className="flex min-w-0 flex-wrap gap-2">
            <legend className="sr-only">Период</legend>
            {PERIOD_OPTIONS.map((option) => (
              <Button
                key={option.value}
                variant={period === option.value ? "primary" : "secondary"}
                aria-pressed={period === option.value}
                onClick={() => onPeriodChange(option.value)}
              >
                {option.label}
              </Button>
            ))}
          </fieldset>
        </div>
      </div>
    </Panel>
  );

  const retryAll = () => {
    void weightsQuery.refetch();
    void measurementsQuery.refetch();
    void waterQuery.refetch();
    void goalQuery.refetch();
    void diaryQuery.refetch();
  };

  if (!endValid) {
    return (
      <div className="space-y-6">
        {periodPanel}
        <Panel>
          <Alert tone="warning">Избери валидна крайна дата, за да видиш графиките.</Alert>
        </Panel>
      </div>
    );
  }

  if (
    weightsQuery.isPending ||
    measurementsQuery.isPending ||
    waterQuery.isPending ||
    goalQuery.isPending ||
    diaryQuery.isPending
  ) {
    return (
      <div className="space-y-6">
        {periodPanel}
        <ProgressLoading label="Зареждане на графиките…" />
      </div>
    );
  }

  if (
    weightsQuery.isError ||
    measurementsQuery.isError ||
    waterQuery.isError ||
    goalQuery.isError ||
    diaryQuery.isError
  ) {
    return (
      <div className="space-y-6">
        {periodPanel}
        <ProgressError title="Графиките не можаха да се заредят" onRetry={retryAll} />
      </div>
    );
  }

  const weights = weightsQuery.data ?? [];
  const measurements = measurementsQuery.data ?? [];
  const waterLogs = waterQuery.data ?? [];
  const diaryEntries = diaryQuery.data ?? [];
  const activeGoal = goalQuery.data?.[0] ?? null;
  const diaryByDate = aggregateDiaryByDate(diaryEntries);

  const targetWeight = profile?.target_weight_kg ?? null;
  const waterGoal = profile?.water_goal_ml ?? DEFAULT_WATER_GOAL_ML;
  const usingDefaultWaterGoal = profile?.water_goal_ml == null;

  // Тегло
  const weightEarliest = earliestDate(weights, endIso);
  const weightStart = rangeStart ?? weightEarliest;
  const weightRows = weightStart
    ? weights.filter((row) => row.date >= weightStart && row.date <= endIso)
    : [];
  const weightDates = buildPeriodDates(endIso, period, weightEarliest);
  const weightSeries = buildDailySeries(weightDates, weightRows, "weight_kg");
  const hasWeightData = weightRows.length > 0;

  // Дневник: калории и макроси
  const diaryEarliest = earliestDate(diaryByDate, endIso);
  const diaryStart = rangeStart ?? diaryEarliest;
  const diaryRows = diaryStart
    ? diaryByDate.filter((row) => row.date >= diaryStart && row.date <= endIso)
    : [];
  const diaryDates = buildPeriodDates(endIso, period, diaryEarliest);
  const diarySeries = buildDailySeries(diaryDates, diaryByDate, [
    "kcal",
    "protein_g",
    "carbs_g",
    "fat_g",
  ]);
  const hasDiaryData = diaryRows.length > 0;

  // Вода
  const waterEarliest = earliestDate(waterLogs, endIso);
  const waterStart = rangeStart ?? waterEarliest;
  const waterRows = waterStart
    ? waterLogs.filter((row) => row.date >= waterStart && row.date <= endIso)
    : [];
  const waterDates = buildPeriodDates(endIso, period, waterEarliest);
  const waterSeries = buildDailySeries(waterDates, waterLogs, "amount_ml");
  const hasWaterData = waterRows.length > 0;

  // Мерки
  const measureEarliest = earliestDate(measurements, endIso);
  const measureStart = rangeStart ?? measureEarliest;
  const measureRows = measureStart
    ? measurements.filter((row) => row.date >= measureStart && row.date <= endIso)
    : [];
  const measureDates = buildPeriodDates(endIso, period, measureEarliest);
  const measureTypes = MEASUREMENT_TYPES.filter((type) =>
    measureRows.some((row) => row.type === type),
  );
  const measureSeries = buildMeasurementSeries(measureDates, measureRows, measureTypes);
  const measureTooltipSeries: ChartSeriesMeta[] = measureTypes.map((type: MeasurementType) => ({
    dataKey: type,
    label: MEASUREMENT_LABELS[type],
    unit: "см",
    color: MEASUREMENT_COLORS[type],
    decimals: 1,
  }));

  return (
    <div className="space-y-6">
      {periodPanel}

      <ChartPanel
        title="Тенденция на теглото"
        description="Линията свързва само дните с реален запис. Празните дни остават празни, а не нула."
      >
        {hasWeightData ? (
          <div className="h-64 w-full min-w-0 sm:h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={weightSeries} margin={CHART_MARGIN}>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART_COLORS.grid} vertical={false} />
                <DateXAxis />
                <ValueYAxis />
                <Tooltip
                  content={<ProgressChartTooltip series={WEIGHT_TOOLTIP_SERIES} />}
                  filterNull={false}
                  cursor={{ stroke: "rgba(21,59,47,0.25)", strokeDasharray: "3 3" }}
                />
                <Legend wrapperStyle={LEGEND_STYLE} />
                {targetWeight != null ? (
                  <ReferenceLine
                    y={targetWeight}
                    stroke={CHART_COLORS.target}
                    strokeDasharray="6 4"
                    ifOverflow="extendDomain"
                    label={{
                      value: targetWeightLabel(targetWeight),
                      position: "insideTopRight",
                      fill: CHART_COLORS.target,
                      fontSize: 11,
                    }}
                  />
                ) : null}
                <Line
                  type="monotone"
                  dataKey="weight_kg"
                  name="Тегло"
                  stroke={CHART_COLORS.weight}
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                  activeDot={{ r: 5 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <EmptyState
            title="Няма записи за тегло в избрания период"
            description="Добави тегло в раздел „Тегло“ или избере друг период."
          />
        )}
        {targetWeight == null ? (
          <p className="mt-3 text-xs leading-5 text-ink/45">
            Няма зададена цел за тегло, затова графиката е без целева линия. Целта се задава в
            Настройки.
          </p>
        ) : null}
      </ChartPanel>

      <Panel className="min-w-0">
        <h2 className="font-display text-2xl font-semibold">Калории и макроси по дни</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-ink/55">
          Само дните с поне един запис в дневника имат стойности. Празните дни са „няма запис“, не
          0.
        </p>
        {activeGoal ? (
          <div className="mt-4 rounded-2xl border border-ink/10 bg-white/50 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="forest">Активна цел</Badge>
              <span className="text-xs font-semibold text-ink/50">
                от {formatDisplayDate(activeGoal.effective_from.slice(0, 10))}
              </span>
            </div>
            <p className="mt-2 text-sm leading-6 text-ink/70">
              {formatNutrient(activeGoal.calories, 0)} kcal · Протеин{" "}
              {formatNutrient(activeGoal.protein_g, 1)} г · Въглехидрати{" "}
              {formatNutrient(activeGoal.carbs_g, 1)} г · Мазнини{" "}
              {formatNutrient(activeGoal.fat_g, 1)} г
            </p>
          </div>
        ) : (
          <p className="mt-3 text-sm leading-6 text-ink/55">
            Няма активна хранителна цел. Когато зададеш цел в Настройки, графиките ще покажат целеви
            линии.
          </p>
        )}

        {hasDiaryData ? (
          <div className="mt-5 space-y-6">
            <div>
              <h3 className="font-display text-xl font-semibold">Калории (kcal)</h3>
              <div className="mt-2 h-64 w-full min-w-0 sm:h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={diarySeries} margin={CHART_MARGIN}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={CHART_COLORS.grid}
                      vertical={false}
                    />
                    <DateXAxis />
                    <ValueYAxis nonNegative width={48} />
                    <Tooltip
                      content={<ProgressChartTooltip series={KCAL_TOOLTIP_SERIES} />}
                      filterNull={false}
                      cursor={{ fill: "rgba(21,59,47,0.05)" }}
                    />
                    <Legend wrapperStyle={LEGEND_STYLE} />
                    {activeGoal ? (
                      <ReferenceLine
                        y={activeGoal.calories}
                        stroke={CHART_COLORS.target}
                        strokeDasharray="6 4"
                        ifOverflow="extendDomain"
                        label={{
                          value: `Цел: ${formatNutrient(activeGoal.calories, 0)} kcal`,
                          position: "insideTopRight",
                          fill: CHART_COLORS.target,
                          fontSize: 11,
                        }}
                      />
                    ) : null}
                    <Bar
                      dataKey="kcal"
                      name="Калории"
                      fill={CHART_COLORS.kcal}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={28}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div>
              <h3 className="font-display text-xl font-semibold">Макроси (г)</h3>
              <div className="mt-2 h-64 w-full min-w-0 sm:h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={diarySeries} margin={CHART_MARGIN}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={CHART_COLORS.grid}
                      vertical={false}
                    />
                    <DateXAxis />
                    <ValueYAxis />
                    <Tooltip
                      content={<ProgressChartTooltip series={MACRO_TOOLTIP_SERIES} />}
                      filterNull={false}
                      cursor={{ stroke: "rgba(21,59,47,0.25)", strokeDasharray: "3 3" }}
                    />
                    <Legend wrapperStyle={LEGEND_STYLE} />
                    {activeGoal ? (
                      <>
                        <ReferenceLine
                          y={activeGoal.protein_g}
                          stroke={CHART_COLORS.protein}
                          strokeDasharray="4 4"
                          ifOverflow="extendDomain"
                          label={{
                            value: `Цел: ${formatNutrient(activeGoal.protein_g, 1)} г`,
                            position: "insideTopRight",
                            fill: CHART_COLORS.protein,
                            fontSize: 10,
                          }}
                        />
                        <ReferenceLine
                          y={activeGoal.carbs_g}
                          stroke={CHART_COLORS.carbs}
                          strokeDasharray="4 4"
                          ifOverflow="extendDomain"
                          label={{
                            value: `Цел: ${formatNutrient(activeGoal.carbs_g, 1)} г`,
                            position: "insideTopRight",
                            fill: CHART_COLORS.carbs,
                            fontSize: 10,
                          }}
                        />
                        <ReferenceLine
                          y={activeGoal.fat_g}
                          stroke={CHART_COLORS.fat}
                          strokeDasharray="4 4"
                          ifOverflow="extendDomain"
                          label={{
                            value: `Цел: ${formatNutrient(activeGoal.fat_g, 1)} г`,
                            position: "insideTopRight",
                            fill: CHART_COLORS.fat,
                            fontSize: 10,
                          }}
                        />
                      </>
                    ) : null}
                    <Line
                      type="monotone"
                      dataKey="protein_g"
                      name="Протеин"
                      stroke={CHART_COLORS.protein}
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                      activeDot={{ r: 5 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="carbs_g"
                      name="Въглехидрати"
                      stroke={CHART_COLORS.carbs}
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                      activeDot={{ r: 5 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="fat_g"
                      name="Мазнини"
                      stroke={CHART_COLORS.fat}
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                      activeDot={{ r: 5 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-5">
            <EmptyState
              title="Няма записи в дневника за избрания период"
              description="Когато запишеш храна в дневника, тук ще се появят калориите и макросите по дни."
            />
          </div>
        )}

        {diarySeries.length > 0 ? (
          <div className="mt-6">
            <h3 className="font-display text-xl font-semibold">Дни в периода</h3>
            <p className="mt-1 text-sm text-ink/55">
              Дните без запис в дневника са отбелязани с „няма запис“.
            </p>
            <div className="mt-3 max-h-96 overflow-auto rounded-2xl border border-ink/10">
              <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
                <thead className="sticky top-0 z-10 bg-paper text-xs uppercase tracking-[0.08em] text-ink/50">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-bold">
                      Дата
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-bold">
                      kcal
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-bold">
                      Протеин, г
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-bold">
                      Въглехидрати, г
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-bold">
                      Мазнини, г
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {diarySeries.map((point) => (
                    <tr key={point.date} className="border-t border-ink/10">
                      <th
                        scope="row"
                        className="whitespace-nowrap px-3 py-2 font-semibold text-ink/70"
                      >
                        {formatDisplayDate(point.date)}
                      </th>
                      {point.kcal == null ? (
                        <td colSpan={4} className="px-3 py-2">
                          <Badge tone="neutral">няма запис</Badge>
                        </td>
                      ) : (
                        <>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatNutrient(point.kcal, 0)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatNutrient(point.protein_g, 1)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatNutrient(point.carbs_g, 1)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatNutrient(point.fat_g, 1)}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartPanel
          title="Вода по дни"
          description="Стълбчетата показват реалните записи. Липсващите дни са „няма запис“, не 0."
        >
          {hasWaterData ? (
            <div className="h-64 w-full min-w-0 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={waterSeries} margin={CHART_MARGIN}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={CHART_COLORS.grid}
                    vertical={false}
                  />
                  <DateXAxis />
                  <ValueYAxis nonNegative width={48} />
                  <Tooltip
                    content={<ProgressChartTooltip series={WATER_TOOLTIP_SERIES} />}
                    filterNull={false}
                    cursor={{ fill: "rgba(21,59,47,0.05)" }}
                  />
                  <Legend wrapperStyle={LEGEND_STYLE} />
                  <ReferenceLine
                    y={waterGoal}
                    stroke={CHART_COLORS.target}
                    strokeDasharray="6 4"
                    ifOverflow="extendDomain"
                    label={{
                      value: `Цел: ${formatNutrient(waterGoal, 0)} мл`,
                      position: "insideTopRight",
                      fill: CHART_COLORS.target,
                      fontSize: 11,
                    }}
                  />
                  <Bar
                    dataKey="amount_ml"
                    name="Вода"
                    fill={CHART_COLORS.water}
                    radius={[6, 6, 0, 0]}
                    maxBarSize={28}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              title="Няма записи за вода в избрания период"
              description="Добави вода в раздел „Вода“ или избере друг период."
            />
          )}
          {usingDefaultWaterGoal ? (
            <p className="mt-3 text-xs leading-5 text-ink/45">
              Цел по подразбиране: {DEFAULT_WATER_GOAL_ML} мл. Можеш да я промениш в Настройки.
            </p>
          ) : null}
        </ChartPanel>

        <ChartPanel
          title="Мерки по дни"
          description="Показани са само видовете с поне един запис в периода. Линиите не свързват липсващите дни."
        >
          {measureTypes.length > 0 ? (
            <div className="h-64 w-full min-w-0 sm:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={measureSeries} margin={CHART_MARGIN}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={CHART_COLORS.grid}
                    vertical={false}
                  />
                  <DateXAxis />
                  <ValueYAxis />
                  <Tooltip
                    content={<ProgressChartTooltip series={measureTooltipSeries} />}
                    filterNull={false}
                    cursor={{ stroke: "rgba(21,59,47,0.25)", strokeDasharray: "3 3" }}
                  />
                  <Legend wrapperStyle={LEGEND_STYLE} />
                  {measureTypes.map((type) => (
                    <Line
                      key={type}
                      type="monotone"
                      dataKey={type}
                      name={MEASUREMENT_LABELS[type]}
                      stroke={MEASUREMENT_COLORS[type]}
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                      activeDot={{ r: 5 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState
              title="Няма мерки в избрания период"
              description="Запиши мярка в раздел „Мерки“ или избере друг период."
            />
          )}
        </ChartPanel>
      </div>
    </div>
  );
}
