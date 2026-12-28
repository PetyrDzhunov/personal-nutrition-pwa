import { LoaderCircle } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Alert, AppDialog, Button, Field, Input, Select } from "../../components/ui";
import { useDbInvalidate } from "../../db/hooks";
import type { MealSlotRow } from "../../db/models";
import { formatDisplayDate, todayIso } from "../../lib/dates";
import { useMealSlots } from "./foodsData";
import { insertDiaryEntry } from "./foodsDb";
import {
  type DiaryEntryInsert,
  errorMessage,
  parseNumberField,
  pickDefaultMealId,
} from "./foodsLogic";

function isValidIsoDate(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00`).getTime())
  );
}

export function DiaryAddFields({
  date,
  onDateChange,
  mealId,
  onMealChange,
  count,
  onCountChange,
  countLabel,
  countHint,
  countError,
  meals,
  mealsLoading,
}: {
  date: string;
  onDateChange: (value: string) => void;
  mealId: number;
  onMealChange: (value: number) => void;
  count: string;
  onCountChange: (value: string) => void;
  countLabel: string;
  countHint?: string;
  countError?: string;
  meals: MealSlotRow[];
  mealsLoading: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field
        label="Дата"
        hint={isValidIsoDate(date) ? `Избрана дата: ${formatDisplayDate(date)}` : "Избери дата."}
      >
        <Input type="date" value={date} onChange={(event) => onDateChange(event.target.value)} />
      </Field>
      <Field label="Хранене" hint={mealsLoading ? "Зареждам храненията…" : undefined}>
        <Select
          value={mealId === 0 ? "" : String(mealId)}
          onChange={(event) => onMealChange(Number(event.target.value))}
          disabled={mealsLoading || meals.length === 0}
        >
          {meals.length === 0 ? (
            <option value="">{mealsLoading ? "Зареждане…" : "Няма хранения"}</option>
          ) : null}
          {meals.map((meal) => (
            <option key={meal.id} value={meal.id}>
              {meal.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={countLabel} hint={countHint} error={countError}>
        <Input
          inputMode="decimal"
          value={count}
          onChange={(event) => onCountChange(event.target.value)}
        />
      </Field>
    </div>
  );
}

export function DiaryAddDialog({
  title,
  description,
  countLabel,
  countHint,
  preview,
  onAdd,
  onClose,
  onAdded,
}: {
  title: string;
  description?: string;
  countLabel: string;
  countHint?: string;
  preview: (count: number) => ReactNode;
  onAdd: (draft: { date: string; mealId: number; count: number }) => DiaryEntryInsert;
  onClose: () => void;
  onAdded: (message: string) => void;
}) {
  const mealSlots = useMealSlots();
  const invalidate = useDbInvalidate();
  const meals = mealSlots.data ?? [];
  const [date, setDate] = useState(todayIso());
  const [mealId, setMealId] = useState(0);
  const [countInput, setCountInput] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (meals.length > 0 && !meals.some((meal) => meal.id === mealId)) {
      setMealId(pickDefaultMealId(meals) ?? 0);
    }
  }, [meals, mealId]);

  const countParsed = parseNumberField(countInput);
  const count = countParsed.state === "value" && countParsed.value > 0 ? countParsed.value : null;
  const countError =
    countInput.trim() !== "" && count == null
      ? "Количеството трябва да е число по-голямо от 0."
      : undefined;

  async function handleAdd() {
    if (!isValidIsoDate(date)) {
      setError("Избери валидна дата.");
      return;
    }
    if (meals.length === 0) {
      setError("Храненията още не са заредени. Изчакай малко и опитай отново.");
      return;
    }
    if (!meals.some((meal) => meal.id === mealId)) {
      setError("Избери хранене.");
      return;
    }
    if (count == null) {
      setError("Въведи количество по-голямо от 0.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const entry = onAdd({ date, mealId, count });
      await insertDiaryEntry(entry);
      invalidate();
      onAdded(`Записът „${entry.label}“ е добавен в дневника за ${formatDisplayDate(date)}.`);
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppDialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) {
          onClose();
        }
      }}
      title={title}
      description={description}
      wide
    >
      <div className="space-y-4">
        <DiaryAddFields
          date={date}
          onDateChange={(value) => {
            setDate(value);
            setError(null);
          }}
          mealId={mealId}
          onMealChange={(value) => {
            setMealId(value);
            setError(null);
          }}
          count={countInput}
          onCountChange={(value) => {
            setCountInput(value);
            setError(null);
          }}
          countLabel={countLabel}
          countHint={countHint}
          countError={countError}
          meals={meals}
          mealsLoading={mealSlots.isLoading}
        />
        {count != null ? (
          <div className="rounded-2xl border border-ink/10 bg-canvas/60 p-3">{preview(count)}</div>
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => void handleAdd()}
            disabled={saving || count == null || meals.length === 0}
          >
            {saving ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}
            Добави в дневник
          </Button>
          <Link
            to="/diary"
            onClick={onClose}
            className="inline-flex min-h-11 items-center rounded-full px-4 py-2 text-sm font-bold text-forest underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
          >
            Виж в дневника
          </Link>
        </div>
      </div>
    </AppDialog>
  );
}
