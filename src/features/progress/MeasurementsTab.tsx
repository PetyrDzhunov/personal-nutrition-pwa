import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import {
  Alert,
  AppDialog,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  Panel,
  Select,
  Stat,
} from "../../components/ui";
import { dbExecute } from "../../db/client";
import { parseNumberInput, useDbData, useDbInvalidate } from "../../db/hooks";
import { MEASUREMENT_LABELS, type MeasurementRow, type MeasurementType } from "../../db/models";
import { formatDisplayDate, todayIso } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";
import {
  MEASUREMENT_TYPES,
  PRIMARY_MEASUREMENT_TYPES,
  SECONDARY_MEASUREMENT_TYPES,
} from "./constants";
import { ProgressError, ProgressLoading } from "./ProgressStates";
import {
  MEASUREMENT_DELETE_SQL,
  MEASUREMENT_UPSERT_SQL,
  MEASUREMENTS_SQL,
  progressKeys,
} from "./queries";
import { isIsoDate, latestMeasurementByType, toEditableNumber } from "./series";

type Feedback = { tone: "info" | "danger"; text: string };

type MeasurementInput = {
  date: string;
  type: MeasurementType;
  valueCm: number;
};

function focusMeasurementForm() {
  document
    .getElementById("measurement-form")
    ?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  document.getElementById("measurement-value")?.focus?.({ preventScroll: true });
}

function LatestMeasurementCard({
  type,
  row,
}: {
  type: MeasurementType;
  row: MeasurementRow | undefined;
}) {
  return (
    <Stat
      label={MEASUREMENT_LABELS[type]}
      value={row ? formatNutrient(row.value_cm, 1) : "—"}
      unit={row ? "см" : undefined}
      hint={row ? formatDisplayDate(row.date) : "Няма запис"}
    />
  );
}

export function MeasurementsTab() {
  const measurementsQuery = useDbData<MeasurementRow>(progressKeys.measurements, MEASUREMENTS_SQL);
  const invalidate = useDbInvalidate();

  const [date, setDate] = useState(todayIso());
  const [type, setType] = useState<MeasurementType>("waist");
  const [valueInput, setValueInput] = useState("");
  const [extraType, setExtraType] = useState<MeasurementType | "">("");
  const [valueError, setValueError] = useState<string | null>(null);
  const [formMessage, setFormMessage] = useState<Feedback | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MeasurementRow | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const measurements = measurementsQuery.data ?? [];
  const latest = latestMeasurementByType(measurements);
  const existingForSelection =
    measurements.find((row) => row.date === date && row.type === type) ?? null;

  const saveMutation = useMutation({
    mutationFn: async (input: MeasurementInput) => {
      await dbExecute(MEASUREMENT_UPSERT_SQL, [input.date, input.type, input.valueCm]);
      return input;
    },
    onSuccess: (input) => {
      void invalidate();
      setValueError(null);
      setFormMessage({
        tone: "info",
        text: `Записана е мярка „${MEASUREMENT_LABELS[input.type]}“ за ${formatDisplayDate(input.date)}.`,
      });
    },
    onError: () => {
      setFormMessage({
        tone: "danger",
        text: "Мярката не можа да се запише. Опитай отново.",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (row: MeasurementRow) => {
      await dbExecute(MEASUREMENT_DELETE_SQL, [row.id]);
      return row;
    },
    onSuccess: (row) => {
      void invalidate();
      setDeleteTarget(null);
      setDeleteError(null);
      if (row.date === date && row.type === type) {
        setValueInput("");
      }
      setFormMessage({
        tone: "info",
        text: `Мярка „${MEASUREMENT_LABELS[row.type]}“ от ${formatDisplayDate(row.date)} е изтрита.`,
      });
    },
    onError: () => {
      setDeleteError("Мярката не можа да се изтрие. Опитай отново.");
    },
  });

  function fillExisting(nextDate: string, nextType: MeasurementType) {
    const existing = measurements.find((row) => row.date === nextDate && row.type === nextType);
    if (existing) {
      setValueInput(toEditableNumber(existing.value_cm));
    }
  }

  function handleDateChange(nextDate: string) {
    setDate(nextDate);
    setValueError(null);
    setFormMessage(null);
    fillExisting(nextDate, type);
  }

  function handleTypeChange(nextType: MeasurementType) {
    setType(nextType);
    setValueError(null);
    setFormMessage(null);
    fillExisting(date, nextType);
  }

  function startEdit(row: MeasurementRow) {
    setDate(row.date);
    setType(row.type);
    setValueInput(toEditableNumber(row.value_cm));
    setValueError(null);
    setFormMessage(null);
    focusMeasurementForm();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormMessage(null);
    if (!isIsoDate(date)) {
      setFormMessage({ tone: "danger", text: "Избери валидна дата." });
      return;
    }
    if (!MEASUREMENT_TYPES.includes(type)) {
      setFormMessage({ tone: "danger", text: "Избери вид мярка от списъка." });
      return;
    }
    const valueCm = parseNumberInput(valueInput);
    if (valueCm == null || valueCm <= 0) {
      setValueError("Въведи стойност в сантиметри, по-голяма от 0.");
      return;
    }
    setValueError(null);
    saveMutation.mutate({ date, type, valueCm });
  }

  function confirmDelete() {
    if (!deleteTarget) {
      return;
    }
    setDeleteError(null);
    deleteMutation.mutate(deleteTarget);
  }

  if (measurementsQuery.isPending) {
    return <ProgressLoading label="Зареждане на мерките…" />;
  }
  if (measurementsQuery.isError) {
    return (
      <ProgressError
        title="Мерките не можаха да се заредят"
        onRetry={() => {
          void measurementsQuery.refetch();
        }}
      />
    );
  }

  const typeOrder = new Map(MEASUREMENT_TYPES.map((item, index) => [item, index]));
  const ordered = [...measurements].sort(
    (a, b) =>
      b.date.localeCompare(a.date) || (typeOrder.get(a.type) ?? 0) - (typeOrder.get(b.type) ?? 0),
  );
  const groups: Array<{ date: string; rows: MeasurementRow[] }> = [];
  for (const row of ordered) {
    const last = groups[groups.length - 1];
    if (last && last.date === row.date) {
      last.rows.push(row);
    } else {
      groups.push({ date: row.date, rows: [row] });
    }
  }

  return (
    <div className="space-y-6">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-2xl font-semibold">Последни мерки</h2>
          <Badge tone="neutral">в сантиметри</Badge>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {PRIMARY_MEASUREMENT_TYPES.map((item) => (
            <LatestMeasurementCard key={item} type={item} row={latest[item]} />
          ))}
          {extraType ? <LatestMeasurementCard type={extraType} row={latest[extraType]} /> : null}
        </div>
        <div className="mt-4 max-w-sm">
          <Field
            label="Още мерки"
            htmlFor="measurement-extra"
            hint="Избери вид, за да видиш последната му стойност."
          >
            <Select
              id="measurement-extra"
              value={extraType}
              onChange={(event) => setExtraType(event.target.value as MeasurementType | "")}
            >
              <option value="">Не е избрана</option>
              {SECONDARY_MEASUREMENT_TYPES.map((item) => (
                <option key={item} value={item}>
                  {MEASUREMENT_LABELS[item]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <Panel>
          <h2 className="font-display text-2xl font-semibold">
            {existingForSelection ? "Редакция на мярка" : "Нова мярка"}
          </h2>
          <p className="mt-2 text-sm leading-6 text-ink/55">
            Един запис за дата и вид. Ако избереш дата с вече записан вид, стойността ще бъде
            обновена вместо да се дублира.
          </p>
          <form id="measurement-form" className="mt-5 space-y-4" onSubmit={handleSubmit} noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Дата" htmlFor="measurement-date">
                <Input
                  id="measurement-date"
                  type="date"
                  value={date}
                  onChange={(event) => handleDateChange(event.target.value)}
                />
              </Field>
              <Field label="Вид мярка" htmlFor="measurement-type">
                <Select
                  id="measurement-type"
                  value={type}
                  onChange={(event) => handleTypeChange(event.target.value as MeasurementType)}
                >
                  {MEASUREMENT_TYPES.map((item) => (
                    <option key={item} value={item}>
                      {MEASUREMENT_LABELS[item]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field
              label="Стойност (см)"
              htmlFor="measurement-value"
              error={valueError ?? undefined}
            >
              <Input
                id="measurement-value"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="Например 82,5"
                value={valueInput}
                aria-invalid={valueError ? true : undefined}
                onChange={(event) => setValueInput(event.target.value)}
              />
            </Field>
            {existingForSelection ? (
              <p className="text-sm leading-6 text-ink/60">
                За {formatDisplayDate(existingForSelection.date)} вече има „
                {MEASUREMENT_LABELS[existingForSelection.type]}“ (
                {formatNutrient(existingForSelection.value_cm, 1)} см). Записването ще го обнови.
              </p>
            ) : isIsoDate(date) ? (
              <p className="text-sm leading-6 text-ink/60">
                За {formatDisplayDate(date)} още няма „{MEASUREMENT_LABELS[type]}“ — ще добавим нов.
              </p>
            ) : null}
            {formMessage ? <Alert tone={formMessage.tone}>{formMessage.text}</Alert> : null}
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? "Записване…"
                : existingForSelection
                  ? "Обнови мярката"
                  : "Запиши мярката"}
            </Button>
          </form>
        </Panel>

        <Panel className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-semibold">История на мерките</h2>
            {measurements.length > 0 ? (
              <Badge tone="neutral">{measurements.length} записа</Badge>
            ) : null}
          </div>
          {groups.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title="Още няма записани мерки"
                description="Избери вид, дата и стойност в сантиметри, за да започнеш историята на обиколките."
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {groups.map((group) => (
                <div key={group.date} className="rounded-2xl border border-ink/10 bg-white/40 p-3">
                  <p className="text-sm font-semibold text-ink/60">
                    {formatDisplayDate(group.date)}
                  </p>
                  <ul className="mt-1 divide-y divide-ink/10">
                    {group.rows.map((row) => (
                      <li
                        key={row.id}
                        className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{MEASUREMENT_LABELS[row.type]}</p>
                          <p className="font-display text-xl font-semibold">
                            {formatNutrient(row.value_cm, 1)}{" "}
                            <span className="font-sans text-xs font-semibold text-ink/45">см</span>
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            aria-label={`Редактирай ${MEASUREMENT_LABELS[row.type]} от ${formatDisplayDate(row.date)}`}
                            onClick={() => startEdit(row)}
                          >
                            Редактирай
                          </Button>
                          <Button
                            variant="ghost"
                            aria-label={`Изтрий ${MEASUREMENT_LABELS[row.type]} от ${formatDisplayDate(row.date)}`}
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(row);
                            }}
                          >
                            Изтрий
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <AppDialog
        open={deleteTarget != null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
        title="Изтриване на мярка"
        description={
          deleteTarget
            ? `Сигурен ли си, че искаш да изтриеш „${MEASUREMENT_LABELS[deleteTarget.type]}“ от ${formatDisplayDate(deleteTarget.date)} (${formatNutrient(deleteTarget.value_cm, 1)} см)?`
            : undefined
        }
      >
        <div className="space-y-4">
          {deleteError ? <Alert tone="danger">{deleteError}</Alert> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="secondary"
              disabled={deleteMutation.isPending}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
            >
              Отказ
            </Button>
            <Button variant="danger" disabled={deleteMutation.isPending} onClick={confirmDelete}>
              {deleteMutation.isPending ? "Изтриване…" : "Изтрий"}
            </Button>
          </div>
        </div>
      </AppDialog>
    </div>
  );
}
