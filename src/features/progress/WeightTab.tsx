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
  Stat,
} from "../../components/ui";
import { dbExecute } from "../../db/client";
import { parseNumberInput, useDbData, useDbInvalidate } from "../../db/hooks";
import type { ProfileRow, WeightRow } from "../../db/models";
import { formatDisplayDate, todayIso } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";
import { ProgressError, ProgressLoading } from "./ProgressStates";
import { progressKeys, WEIGHT_DELETE_SQL, WEIGHT_UPSERT_SQL, WEIGHTS_SQL } from "./queries";
import { formatSignedNumber, isIsoDate, toEditableNumber } from "./series";

type Feedback = { tone: "info" | "danger"; text: string };

type WeightInput = {
  date: string;
  weightKg: number;
  note: string | null;
};

function focusWeightForm() {
  document.getElementById("weight-form")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  document.getElementById("weight-value")?.focus?.({ preventScroll: true });
}

export function WeightTab({ profile }: { profile: ProfileRow | null }) {
  const weightsQuery = useDbData<WeightRow>(progressKeys.weights, WEIGHTS_SQL);
  const invalidate = useDbInvalidate();

  const [date, setDate] = useState(todayIso());
  const [weightInput, setWeightInput] = useState("");
  const [note, setNote] = useState("");
  const [weightError, setWeightError] = useState<string | null>(null);
  const [formMessage, setFormMessage] = useState<Feedback | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WeightRow | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const weights = weightsQuery.data ?? [];
  const ascending = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const initialWeight = ascending[0] ?? null;
  const currentWeight = ascending[ascending.length - 1] ?? null;
  const targetWeight = profile?.target_weight_kg ?? null;
  const existingForDate = weights.find((row) => row.date === date) ?? null;
  const change =
    initialWeight && currentWeight ? currentWeight.weight_kg - initialWeight.weight_kg : null;
  const remaining =
    currentWeight && targetWeight != null ? Math.abs(currentWeight.weight_kg - targetWeight) : null;

  const saveMutation = useMutation({
    mutationFn: async (input: WeightInput) => {
      await dbExecute(WEIGHT_UPSERT_SQL, [input.date, input.weightKg, input.note]);
      return input;
    },
    onSuccess: (input) => {
      void invalidate();
      setWeightError(null);
      setFormMessage({
        tone: "info",
        text: `Теглото за ${formatDisplayDate(input.date)} е записано.`,
      });
    },
    onError: () => {
      setFormMessage({
        tone: "danger",
        text: "Теглото не можа да се запише. Опитай отново.",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (targetDate: string) => {
      await dbExecute(WEIGHT_DELETE_SQL, [targetDate]);
      return targetDate;
    },
    onSuccess: (targetDate) => {
      void invalidate();
      setDeleteTarget(null);
      setDeleteError(null);
      if (targetDate === date) {
        setWeightInput("");
        setNote("");
      }
      setFormMessage({
        tone: "info",
        text: `Записът от ${formatDisplayDate(targetDate)} е изтрит.`,
      });
    },
    onError: () => {
      setDeleteError("Записът не можа да се изтрие. Опитай отново.");
    },
  });

  function handleDateChange(nextDate: string) {
    setDate(nextDate);
    setWeightError(null);
    setFormMessage(null);
    const existing = weights.find((row) => row.date === nextDate);
    if (existing) {
      setWeightInput(toEditableNumber(existing.weight_kg));
      setNote(existing.note ?? "");
    }
  }

  function startEdit(row: WeightRow) {
    setDate(row.date);
    setWeightInput(toEditableNumber(row.weight_kg));
    setNote(row.note ?? "");
    setWeightError(null);
    setFormMessage(null);
    focusWeightForm();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormMessage(null);
    if (!isIsoDate(date)) {
      setFormMessage({ tone: "danger", text: "Избери валидна дата." });
      return;
    }
    const weightKg = parseNumberInput(weightInput);
    if (weightKg == null || weightKg <= 0) {
      setWeightError("Въведи тегло в килограми, по-голямо от 0.");
      return;
    }
    setWeightError(null);
    const trimmedNote = note.trim();
    saveMutation.mutate({
      date,
      weightKg,
      note: trimmedNote === "" ? null : trimmedNote,
    });
  }

  function confirmDelete() {
    if (!deleteTarget) {
      return;
    }
    setDeleteError(null);
    deleteMutation.mutate(deleteTarget.date);
  }

  if (weightsQuery.isPending) {
    return <ProgressLoading label="Зареждане на теглото…" />;
  }
  if (weightsQuery.isError) {
    return (
      <ProgressError
        title="Теглото не можа да се зареди"
        onRetry={() => {
          void weightsQuery.refetch();
        }}
      />
    );
  }

  const history = [...weights].sort((a, b) => b.date.localeCompare(a.date));
  const formTitle = existingForDate ? "Редакция на тегло" : "Ново тегло";
  const targetHint =
    targetWeight == null
      ? "Задай цел в Настройки"
      : remaining == null
        ? "Очаква се текущо тегло"
        : remaining < 0.05
          ? "Целта е достигната"
          : `Остават ${formatNutrient(remaining, 1)} кг`;

  return (
    <div className="space-y-6">
      {profile == null ? (
        <Alert tone="warning">
          Профилът още не е настроен. Задай цел за тегло в Настройки — записите на тегло работят и
          без профил. Ако си въвел начално тегло при първоначалната настройка, то вече е в историята
          и не се дублира.
        </Alert>
      ) : null}

      <Panel>
        <h2 className="font-display text-2xl font-semibold">Обобщение</h2>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat
            label="Начално"
            value={initialWeight ? formatNutrient(initialWeight.weight_kg, 1) : "—"}
            unit={initialWeight ? "кг" : undefined}
            hint={initialWeight ? formatDisplayDate(initialWeight.date) : "Няма запис"}
          />
          <Stat
            label="Текущо"
            value={currentWeight ? formatNutrient(currentWeight.weight_kg, 1) : "—"}
            unit={currentWeight ? "кг" : undefined}
            hint={currentWeight ? formatDisplayDate(currentWeight.date) : "Няма запис"}
            accent
          />
          <Stat
            label="Цел"
            value={targetWeight != null ? formatNutrient(targetWeight, 1) : "—"}
            unit={targetWeight != null ? "кг" : undefined}
            hint={targetHint}
          />
          <Stat
            label="Разлика"
            value={change != null ? formatSignedNumber(change, 1) : "—"}
            unit={change != null ? "кг" : undefined}
            hint="спрямо началното тегло"
          />
        </div>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <Panel>
          <h2 className="font-display text-2xl font-semibold">{formTitle}</h2>
          <p className="mt-2 text-sm leading-6 text-ink/55">
            Един запис на дата. Ако за избраната дата вече има тегло, то ще бъде обновено.
          </p>
          <form id="weight-form" className="mt-5 space-y-4" onSubmit={handleSubmit} noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Дата" htmlFor="weight-date">
                <Input
                  id="weight-date"
                  type="date"
                  value={date}
                  onChange={(event) => handleDateChange(event.target.value)}
                />
              </Field>
              <Field label="Тегло (кг)" htmlFor="weight-value" error={weightError ?? undefined}>
                <Input
                  id="weight-value"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="Например 72,5"
                  value={weightInput}
                  aria-invalid={weightError ? true : undefined}
                  onChange={(event) => setWeightInput(event.target.value)}
                />
              </Field>
            </div>
            <Field label="Бележка (по избор)" htmlFor="weight-note">
              <Input
                id="weight-note"
                type="text"
                maxLength={240}
                autoComplete="off"
                placeholder="Например: сутрин, на празен стомах"
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            {existingForDate ? (
              <p className="text-sm leading-6 text-ink/60">
                За {formatDisplayDate(existingForDate.date)} вече има запис (
                {formatNutrient(existingForDate.weight_kg, 1)} кг). Записването ще го обнови.
              </p>
            ) : isIsoDate(date) ? (
              <p className="text-sm leading-6 text-ink/60">
                За {formatDisplayDate(date)} още няма запис — ще добавим нов.
              </p>
            ) : null}
            {formMessage ? <Alert tone={formMessage.tone}>{formMessage.text}</Alert> : null}
            <Button type="submit" disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? "Записване…"
                : existingForDate
                  ? "Обнови теглото"
                  : "Запиши теглото"}
            </Button>
          </form>
        </Panel>

        <Panel className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-semibold">История на теглото</h2>
            {history.length > 0 ? <Badge tone="neutral">{history.length} записа</Badge> : null}
          </div>
          {history.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title="Още няма записано тегло"
                description="Запиши първото си тегло във формата. Ако си въвел начално тегло при първоначалната настройка, то вече е тук — не е нужно да го въвеждаш повторно."
              />
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-ink/10">
              {history.map((row) => (
                <li
                  key={row.date}
                  className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-ink/60">
                        {formatDisplayDate(row.date)}
                      </span>
                      {row.date === date ? <Badge tone="forest">Избрана дата</Badge> : null}
                    </div>
                    <p className="mt-1 font-display text-2xl font-semibold">
                      {formatNutrient(row.weight_kg, 1)}{" "}
                      <span className="font-sans text-xs font-semibold text-ink/45">кг</span>
                    </p>
                    {row.note ? (
                      <p className="mt-1 break-words text-sm leading-6 text-ink/60">{row.note}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      aria-label={`Редактирай теглото от ${formatDisplayDate(row.date)}`}
                      onClick={() => startEdit(row)}
                    >
                      Редактирай
                    </Button>
                    <Button
                      variant="ghost"
                      aria-label={`Изтрий теглото от ${formatDisplayDate(row.date)}`}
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
        title="Изтриване на тегло"
        description={
          deleteTarget
            ? `Сигурен ли си, че искаш да изтриеш записа от ${formatDisplayDate(deleteTarget.date)} (${formatNutrient(deleteTarget.weight_kg, 1)} кг)?`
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
