import { useEffect, useState } from "react";
import { Alert, AppDialog, Button, Field, Input, Select } from "../../components/ui";
import { useDbInvalidate } from "../../db/hooks";
import type { MealSlotRow } from "../../db/models";
import { formatDisplayDate } from "../../lib/dates";
import { insertDiaryEntry } from "./diaryApi";
import {
  errorMessage,
  isValidIsoDate,
  parseOptionalNonNegative,
  parseRequiredNonNegative,
  quickAddSnapshot,
} from "./logic";

type QuickAddDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  date: string;
  initialMealId: number;
  mealSlots: MealSlotRow[];
};

export function QuickAddDialog({
  open,
  onOpenChange,
  date,
  initialMealId,
  mealSlots,
}: QuickAddDialogProps) {
  const invalidate = useDbInvalidate();
  const [dateInput, setDateInput] = useState(date);
  const [mealId, setMealId] = useState(initialMealId);
  const [label, setLabel] = useState("Бързо добавяне");
  const [kcal, setKcal] = useState("");
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  const [fiber, setFiber] = useState("");
  const [sugars, setSugars] = useState("");
  const [sodium, setSodium] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setDateInput(date);
    setMealId(initialMealId);
    setLabel("Бързо добавяне");
    setKcal("");
    setProtein("");
    setCarbs("");
    setFat("");
    setFiber("");
    setSugars("");
    setSodium("");
    setError(null);
    setSaving(false);
  }, [open, date, initialMealId]);

  async function handleSubmit() {
    if (saving) {
      return;
    }
    setError(null);
    if (!isValidIsoDate(dateInput)) {
      setError("Избери валидна дата.");
      return;
    }
    if (!mealSlots.some((slot) => slot.id === mealId)) {
      setError("Избери валидно хранене.");
      return;
    }
    const trimmedLabel = label.trim();
    if (trimmedLabel === "") {
      setError("Въведи етикет за записа.");
      return;
    }

    const kcalResult = parseRequiredNonNegative(kcal, "Калории");
    if (!kcalResult.ok) {
      setError(kcalResult.error);
      return;
    }
    const proteinResult = parseOptionalNonNegative(protein, "Протеин");
    if (!proteinResult.ok) {
      setError(proteinResult.error);
      return;
    }
    const carbsResult = parseOptionalNonNegative(carbs, "Въглехидрати");
    if (!carbsResult.ok) {
      setError(carbsResult.error);
      return;
    }
    const fatResult = parseOptionalNonNegative(fat, "Мазнини");
    if (!fatResult.ok) {
      setError(fatResult.error);
      return;
    }
    const fiberResult = parseOptionalNonNegative(fiber, "Фибри");
    if (!fiberResult.ok) {
      setError(fiberResult.error);
      return;
    }
    const sugarsResult = parseOptionalNonNegative(sugars, "Захари");
    if (!sugarsResult.ok) {
      setError(sugarsResult.error);
      return;
    }
    const sodiumResult = parseOptionalNonNegative(sodium, "Натрий");
    if (!sodiumResult.ok) {
      setError(sodiumResult.error);
      return;
    }

    setSaving(true);
    try {
      await insertDiaryEntry({
        date: dateInput,
        mealId,
        sourceType: "quick_add",
        sourceId: null,
        label: trimmedLabel,
        details: null,
        servings: 1,
        grams: null,
        snapshot: quickAddSnapshot({
          kcal: kcalResult.value,
          protein_g: proteinResult.value,
          carbs_g: carbsResult.value,
          fat_g: fatResult.value,
          fiber_g: fiberResult.value,
          sugars_g: sugarsResult.value,
          sodium_mg: sodiumResult.value,
        }),
      });
      invalidate();
      onOpenChange(false);
    } catch (err: unknown) {
      setError(`Записът не беше запазен: ${errorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Бързо добавяне"
      description={`Калории и макроси без конкретна храна · ${formatDisplayDate(date)}`}
      wide
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void handleSubmit();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Дата">
            <Input
              type="date"
              value={dateInput}
              onChange={(event) => setDateInput(event.target.value)}
            />
          </Field>
          <Field label="Хранене">
            <Select value={mealId} onChange={(event) => setMealId(Number(event.target.value))}>
              {mealSlots.map((slot) => (
                <option key={slot.id} value={slot.id}>
                  {slot.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field label="Етикет">
          <Input
            type="text"
            value={label}
            maxLength={120}
            onChange={(event) => setLabel(event.target.value)}
          />
        </Field>

        <Field label="Калории (kcal)" hint="Задължително поле, стойност ≥ 0.">
          <Input
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            value={kcal}
            onChange={(event) => setKcal(event.target.value)}
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Протеин (г)">
            <Input
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={protein}
              onChange={(event) => setProtein(event.target.value)}
            />
          </Field>
          <Field label="Въглехидрати (г)">
            <Input
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={carbs}
              onChange={(event) => setCarbs(event.target.value)}
            />
          </Field>
          <Field label="Мазнини (г)">
            <Input
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={fat}
              onChange={(event) => setFat(event.target.value)}
            />
          </Field>
          <Field label="Фибри (г)">
            <Input
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={fiber}
              onChange={(event) => setFiber(event.target.value)}
            />
          </Field>
          <Field label="Захари (г)">
            <Input
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={sugars}
              onChange={(event) => setSugars(event.target.value)}
            />
          </Field>
          <Field label="Натрий (мг)">
            <Input
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={sodium}
              onChange={(event) => setSodium(event.target.value)}
            />
          </Field>
        </div>

        <p className="text-xs leading-5 text-ink/45">
          Протеин, въглехидрати и мазнини: празно поле се записва като 0. Фибри, захари и натрий:
          празно поле остава без стойност („—“).
        </p>

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Отказ
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Записване…" : "Добави в дневника"}
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}
