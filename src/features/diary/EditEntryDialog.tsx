import { useEffect, useState } from "react";
import { Alert, AppDialog, Badge, Button, Field, Input, Select } from "../../components/ui";
import { parseNumberInput, useDbInvalidate } from "../../db/hooks";
import type { DiaryEntryRow, MealSlotRow } from "../../db/models";
import { formatNutrient } from "../../lib/nutrition";
import { updateDiaryEntry } from "./diaryApi";
import {
  ENTRY_TYPE_LABEL,
  errorMessage,
  formatAmount,
  isValidIsoDate,
  parseOptionalNonNegative,
  parseRequiredNonNegative,
  type QuantityEdit,
  quantityEdit,
  quickAddSnapshot,
} from "./logic";

type EditEntryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: DiaryEntryRow | null;
  mealSlots: MealSlotRow[];
};

export function EditEntryDialog({ open, onOpenChange, entry, mealSlots }: EditEntryDialogProps) {
  const invalidate = useDbInvalidate();
  const [date, setDate] = useState("");
  const [mealId, setMealId] = useState(mealSlots[0]?.id ?? 1);
  const [quantityInput, setQuantityInput] = useState("1");
  const [label, setLabel] = useState("");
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
    if (!open || !entry) {
      return;
    }
    setDate(entry.date);
    setMealId(entry.meal_id);
    setError(null);
    setSaving(false);
    if (entry.source_type === "quick_add") {
      setLabel(entry.label);
      setKcal(String(entry.kcal));
      setProtein(String(entry.protein_g));
      setCarbs(String(entry.carbs_g));
      setFat(String(entry.fat_g));
      setFiber(entry.fiber_g == null ? "" : String(entry.fiber_g));
      setSugars(entry.sugars_g == null ? "" : String(entry.sugars_g));
      setSodium(entry.sodium_mg == null ? "" : String(entry.sodium_mg));
      setQuantityInput("");
    } else {
      setLabel("");
      setKcal("");
      setProtein("");
      setCarbs("");
      setFat("");
      setFiber("");
      setSugars("");
      setSodium("");
      setQuantityInput(
        entry.source_type === "food" && entry.grams != null
          ? String(entry.grams)
          : String(entry.servings),
      );
    }
  }, [open, entry]);

  if (!entry) {
    return null;
  }

  const isQuickAdd = entry.source_type === "quick_add";
  const gramsMode = entry.source_type === "food" && entry.grams != null;
  const quantityLabel = gramsMode
    ? "Количество (г)"
    : entry.source_type === "saved_meal"
      ? "Брой ястия"
      : "Брой порции";
  const quantityHint = gramsMode
    ? `Текущо: ${formatAmount(entry.grams, 1, "г")} (${formatNutrient(entry.servings, 2)} порц.)`
    : `Текущо: ${formatNutrient(entry.servings, 2)} порц.`;

  let quantityResult: QuantityEdit | null = null;
  let quantityError: string | null = null;
  if (!isQuickAdd) {
    const parsed = parseNumberInput(quantityInput);
    if (parsed == null || parsed <= 0) {
      quantityError = gramsMode
        ? "Въведи количество в грамове, по-голямо от 0."
        : "Въведи брой порции, по-голям от 0.";
    } else {
      quantityResult = quantityEdit(entry, {
        mode: gramsMode ? "grams" : "servings",
        value: parsed,
      });
    }
  }

  async function handleSubmit() {
    if (!entry || saving) {
      return;
    }
    setError(null);
    if (!isValidIsoDate(date)) {
      setError("Избери валидна дата.");
      return;
    }
    if (!mealSlots.some((slot) => slot.id === mealId)) {
      setError("Избери валидно хранене.");
      return;
    }

    if (entry.source_type === "quick_add") {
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
        await updateDiaryEntry({
          id: entry.id,
          date,
          mealId,
          label: trimmedLabel,
          details: entry.details,
          servings: entry.servings,
          grams: entry.grams,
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
        setError(`Промените не бяха запазени: ${errorMessage(err)}`);
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!quantityResult) {
      setError(quantityError ?? "Въведи валидно количество.");
      return;
    }
    setSaving(true);
    try {
      await updateDiaryEntry({
        id: entry.id,
        date,
        mealId,
        label: entry.label,
        details: entry.details,
        servings: quantityResult.servings,
        grams: quantityResult.grams,
        snapshot: quantityResult.snapshot,
      });
      invalidate();
      onOpenChange(false);
    } catch (err: unknown) {
      setError(`Промените не бяха запазени: ${errorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Редакция на запис"
      description="Промени количеството, датата или храненето. Стойностите се преизчисляват от записаната моментна снимка."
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
        <div className="rounded-2xl border border-ink/10 bg-white/50 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={entry.source_type === "quick_add" ? "coral" : "neutral"}>
              {ENTRY_TYPE_LABEL[entry.source_type]}
            </Badge>
            {entry.details ? (
              <span className="break-words text-xs text-ink/50">{entry.details}</span>
            ) : null}
          </div>
          <p className="mt-2 break-words font-semibold">{entry.label}</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Дата">
            <Input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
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

        {entry.source_type === "quick_add" ? (
          <>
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
              Протеин, въглехидрати и мазнини: празно поле се записва като 0. Фибри, захари и
              натрий: празно поле остава без стойност („—“).
            </p>
          </>
        ) : (
          <>
            <Field label={quantityLabel} hint={quantityHint}>
              <Input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={quantityInput}
                onChange={(event) => setQuantityInput(event.target.value)}
              />
            </Field>
            {quantityResult ? (
              <div className="rounded-2xl border border-ink/10 bg-white/60 p-3">
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                  Нови стойности
                </p>
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                  <span className="font-semibold text-ink">
                    {formatNutrient(quantityResult.snapshot.kcal, 1)} kcal
                  </span>
                  <span>Протеин {formatAmount(quantityResult.snapshot.protein_g, 1, "г")}</span>
                  <span>Въглехидрати {formatAmount(quantityResult.snapshot.carbs_g, 1, "г")}</span>
                  <span>Мазнини {formatAmount(quantityResult.snapshot.fat_g, 1, "г")}</span>
                  <span>Фибри {formatAmount(quantityResult.snapshot.fiber_g, 1, "г")}</span>
                  <span>Захари {formatAmount(quantityResult.snapshot.sugars_g, 1, "г")}</span>
                  <span>Натрий {formatAmount(quantityResult.snapshot.sodium_mg, 1, "мг")}</span>
                </p>
                <p className="mt-2 text-xs text-ink/50">
                  Грамове: {formatAmount(quantityResult.grams, 1, "г")} · Порции:{" "}
                  {formatNutrient(quantityResult.servings, 2)}
                </p>
              </div>
            ) : quantityError ? (
              <Alert tone="warning">{quantityError}</Alert>
            ) : null}
          </>
        )}

        {error ? <Alert tone="danger">{error}</Alert> : null}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Отказ
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Записване…" : "Запази промените"}
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}
