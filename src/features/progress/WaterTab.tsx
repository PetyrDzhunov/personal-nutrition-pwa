import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import {
  Alert,
  AppDialog,
  Badge,
  Button,
  Field,
  Input,
  Panel,
  ProgressBar,
} from "../../components/ui";
import { dbExecute } from "../../db/client";
import { parseNumberInput, useDbData, useDbInvalidate } from "../../db/hooks";
import type { ProfileRow, WaterLogRow } from "../../db/models";
import { formatDisplayDate, todayIso } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";
import { DEFAULT_WATER_GOAL_ML } from "./constants";
import { ProgressError, ProgressLoading } from "./ProgressStates";
import { progressKeys, WATER_ADJUST_SQL, WATER_RESET_SQL, WATER_SQL } from "./queries";
import { isIsoDate } from "./series";

type Feedback = { tone: "info" | "danger"; text: string };

type PendingAction =
  | { kind: "subtract"; date: string; delta: number; amount: number }
  | { kind: "reset"; date: string; amount: number };

type AdjustWaterInput = { date: string; delta: number; origin: "quick" | "dialog" };

function pendingDescription(action: PendingAction | null): string | undefined {
  if (!action) {
    return undefined;
  }
  if (action.kind === "subtract") {
    return `Ще намалиш водата за ${formatDisplayDate(action.date)} с ${formatNutrient(Math.abs(action.delta), 0)} мл. Ако количеството е по-малко, ще стане 0 мл.`;
  }
  return `Ще премахнеш целия запис за вода (${formatNutrient(action.amount, 0)} мл) за ${formatDisplayDate(action.date)}. Денят ще остане без запис.`;
}

export function WaterTab({ profile }: { profile: ProfileRow | null }) {
  const waterQuery = useDbData<WaterLogRow>(progressKeys.water, WATER_SQL);
  const invalidate = useDbInvalidate();

  const [date, setDate] = useState(todayIso());
  const [customInput, setCustomInput] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const [message, setMessage] = useState<Feedback | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const logs = waterQuery.data ?? [];
  const today = todayIso();
  const dateValid = isIsoDate(date);
  const selectedLog = logs.find((row) => row.date === date) ?? null;
  const amount = selectedLog?.amount_ml ?? 0;
  const goal = profile?.water_goal_ml ?? DEFAULT_WATER_GOAL_ML;
  const usingDefaultGoal = profile?.water_goal_ml == null;
  const percent = goal > 0 ? Math.round((amount / goal) * 100) : 0;
  const goalReached = goal > 0 && amount >= goal;
  const remaining = Math.max(0, goal - amount);

  const adjustMutation = useMutation({
    mutationFn: async (input: AdjustWaterInput) => {
      await dbExecute(WATER_ADJUST_SQL, [input.date, input.delta, input.delta]);
      return input;
    },
    onSuccess: (input) => {
      void invalidate();
      setPending(null);
      setDialogError(null);
      setMessage({
        tone: "info",
        text:
          input.delta >= 0
            ? `Добавени са ${formatNutrient(input.delta, 0)} мл за ${formatDisplayDate(input.date)}.`
            : `Намалена е водата за ${formatDisplayDate(input.date)} с ${formatNutrient(Math.abs(input.delta), 0)} мл.`,
      });
    },
    onError: (_error, input) => {
      const text = "Водата не можа да се запише. Опитай отново.";
      if (input.origin === "dialog") {
        setDialogError(text);
      } else {
        setMessage({ tone: "danger", text });
      }
    },
  });

  const resetMutation = useMutation({
    mutationFn: async (input: { date: string }) => {
      await dbExecute(WATER_RESET_SQL, [input.date]);
      return input;
    },
    onSuccess: (input) => {
      void invalidate();
      setPending(null);
      setDialogError(null);
      setMessage({
        tone: "info",
        text: `Водата за ${formatDisplayDate(input.date)} е премахната.`,
      });
    },
    onError: () => {
      setDialogError("Водата не можа да се премахне. Опитай отново.");
    },
  });

  function addQuick(delta: number) {
    if (!dateValid) {
      setMessage({ tone: "danger", text: "Избери валидна дата." });
      return;
    }
    setMessage(null);
    adjustMutation.mutate({ date, delta, origin: "quick" });
  }

  function handleCustomAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    if (!dateValid) {
      setCustomError("Избери валидна дата.");
      return;
    }
    const customAmount = parseNumberInput(customInput);
    if (customAmount == null || customAmount <= 0 || !Number.isInteger(customAmount)) {
      setCustomError("Въведи цяло число милилитри, по-голямо от 0.");
      return;
    }
    setCustomError(null);
    setCustomInput("");
    adjustMutation.mutate({ date, delta: customAmount, origin: "quick" });
  }

  function openSubtract() {
    if (!dateValid || amount <= 0) {
      return;
    }
    setDialogError(null);
    setPending({ kind: "subtract", date, delta: -250, amount });
  }

  function openReset() {
    if (!dateValid || selectedLog == null) {
      return;
    }
    setDialogError(null);
    setPending({ kind: "reset", date, amount });
  }

  function confirmPending() {
    if (!pending) {
      return;
    }
    setDialogError(null);
    if (pending.kind === "reset") {
      resetMutation.mutate({ date: pending.date });
      return;
    }
    adjustMutation.mutate({ date: pending.date, delta: pending.delta, origin: "dialog" });
  }

  if (waterQuery.isPending) {
    return <ProgressLoading label="Зареждане на водата…" />;
  }
  if (waterQuery.isError) {
    return (
      <ProgressError
        title="Водата не можа да се зареди"
        onRetry={() => {
          void waterQuery.refetch();
        }}
      />
    );
  }

  const dialogBusy = adjustMutation.isPending || resetMutation.isPending;
  const dialogTitle = pending?.kind === "reset" ? "Нулиране на деня" : "Премахване на вода";
  const dialogConfirmLabel = dialogBusy
    ? "Изпълнение…"
    : pending?.kind === "reset"
      ? "Нулирай деня"
      : "Премахни 250 мл";

  return (
    <div className="space-y-6">
      <Panel>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-semibold">Вода</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-ink/55">
              Дневният преглед показва 0 мл за ден без запис. В графиките празните дни са „няма
              запис“, не 0.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Дата" htmlFor="water-date" className="w-44">
              <Input
                id="water-date"
                type="date"
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  setCustomError(null);
                  setMessage(null);
                }}
              />
            </Field>
            <Button
              variant="secondary"
              disabled={date === today}
              onClick={() => {
                setDate(today);
                setCustomError(null);
                setMessage(null);
              }}
            >
              Днес
            </Button>
          </div>
        </div>

        <div className="mt-5 space-y-3">
          {profile == null ? (
            <Alert tone="warning">
              Профилът още не е настроен. Използва се цел за вода {DEFAULT_WATER_GOAL_ML} мл по
              подразбиране. Можеш да зададеш своя цел в Настройки.
            </Alert>
          ) : usingDefaultGoal ? (
            <Alert tone="info">
              Няма зададена цел за вода в профила. Използва се {DEFAULT_WATER_GOAL_ML} мл по
              подразбиране — можеш да я промениш в Настройки.
            </Alert>
          ) : null}
          {!dateValid ? <Alert tone="warning">Избери валидна дата.</Alert> : null}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-xl font-semibold">
            {dateValid ? `Вода за ${formatDisplayDate(date)}` : "Вода за избраната дата"}
          </h3>
          <Badge tone={goalReached ? "forest" : "neutral"}>{percent}% от целта</Badge>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-x-2 gap-y-1">
          <p className="font-display text-4xl font-semibold leading-none sm:text-5xl">
            {formatNutrient(amount, 0)}
          </p>
          <p className="text-base font-semibold text-ink/50">/ {formatNutrient(goal, 0)} мл</p>
          {selectedLog == null ? <Badge tone="neutral">няма запис</Badge> : null}
        </div>
        <div className="mt-4">
          <ProgressBar value={amount} max={goal} />
          <progress
            className="sr-only"
            value={Math.min(amount, goal)}
            max={goal}
            aria-label={`Вода за ${dateValid ? formatDisplayDate(date) : "избраната дата"}: ${formatNutrient(amount, 0)} от ${formatNutrient(goal, 0)} мл`}
          />
          <p className="mt-2 text-sm text-ink/55">
            {goalReached
              ? "Целта за деня е постигната."
              : `Остават ${formatNutrient(remaining, 0)} мл до целта.`}
          </p>
        </div>
      </Panel>

      <Panel>
        <h2 className="font-display text-2xl font-semibold">Добавяне на вода</h2>
        <p className="mt-2 text-sm leading-6 text-ink/55">
          Бързите бутони добавят веднага. Премахването и нулирането искат потвърждение.
        </p>
        {message ? (
          <div className="mt-4">
            <Alert tone={message.tone}>{message.text}</Alert>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant="sun"
            disabled={!dateValid || adjustMutation.isPending}
            onClick={() => addQuick(250)}
          >
            +250 мл
          </Button>
          <Button
            variant="sun"
            disabled={!dateValid || adjustMutation.isPending}
            onClick={() => addQuick(500)}
          >
            +500 мл
          </Button>
          <Button
            variant="secondary"
            disabled={!dateValid || adjustMutation.isPending || amount <= 0}
            onClick={openSubtract}
          >
            −250 мл
          </Button>
          <Button
            variant="secondary"
            disabled={!dateValid || adjustMutation.isPending || selectedLog == null}
            onClick={openReset}
          >
            Нулирай деня
          </Button>
        </div>

        <form
          className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={handleCustomAdd}
          noValidate
        >
          <Field
            className="sm:flex-1"
            label="Друго количество (мл)"
            htmlFor="water-custom"
            error={customError ?? undefined}
          >
            <Input
              id="water-custom"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Например 300"
              value={customInput}
              aria-invalid={customError ? true : undefined}
              onChange={(event) => setCustomInput(event.target.value)}
            />
          </Field>
          <Button type="submit" disabled={!dateValid || adjustMutation.isPending}>
            {adjustMutation.isPending ? "Добавяне…" : "Добави"}
          </Button>
        </form>
      </Panel>

      <AppDialog
        open={pending != null}
        onOpenChange={(open) => {
          if (!open) {
            setPending(null);
            setDialogError(null);
          }
        }}
        title={dialogTitle}
        description={pendingDescription(pending)}
      >
        <div className="space-y-4">
          {dialogError ? <Alert tone="danger">{dialogError}</Alert> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="secondary"
              disabled={dialogBusy}
              onClick={() => {
                setPending(null);
                setDialogError(null);
              }}
            >
              Отказ
            </Button>
            <Button variant="danger" disabled={dialogBusy} onClick={confirmPending}>
              {dialogConfirmLabel}
            </Button>
          </div>
        </div>
      </AppDialog>
    </div>
  );
}
