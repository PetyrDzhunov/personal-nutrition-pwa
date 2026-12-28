import { useEffect, useState } from "react";
import { Alert, AppDialog, Button, Field, Input, Select } from "../../components/ui";
import { useDbInvalidate } from "../../db/hooks";
import type { DiaryEntryRow, MealSlotRow } from "../../db/models";
import { formatDisplayDate, shiftIsoDate } from "../../lib/dates";
import { type CopyScope, copyDiaryEntries } from "./diaryApi";
import { errorMessage, isValidIsoDate } from "./logic";

export type CopyInitialScope = { type: "day" } | { type: "meal"; mealId: number };

type CopyDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sourceDate: string;
  mealSlots: MealSlotRow[];
  entries: DiaryEntryRow[];
  initialScope: CopyInitialScope | null;
  onCopied: (count: number, targetDate: string) => void;
};

export function CopyDialog({
  open,
  onOpenChange,
  sourceDate,
  mealSlots,
  entries,
  initialScope,
  onCopied,
}: CopyDialogProps) {
  const invalidate = useDbInvalidate();
  const [scope, setScope] = useState<CopyScope>(initialScope?.type ?? "day");
  const [copyMealId, setCopyMealId] = useState(
    initialScope?.type === "meal" ? initialScope.mealId : (mealSlots[0]?.id ?? 1),
  );
  const [targetDate, setTargetDate] = useState(shiftIsoDate(sourceDate, 1));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setScope(initialScope?.type ?? "day");
    setCopyMealId(initialScope?.type === "meal" ? initialScope.mealId : (mealSlots[0]?.id ?? 1));
    setTargetDate(shiftIsoDate(sourceDate, 1));
    setError(null);
    setSaving(false);
  }, [open, sourceDate, initialScope, mealSlots]);

  const scopeValue = scope === "day" ? "day" : `meal:${copyMealId}`;
  const sourceCount = entries.filter(
    (entry) => entry.date === sourceDate && (scope === "day" || entry.meal_id === copyMealId),
  ).length;
  const selectedMealName = mealSlots.find((slot) => slot.id === copyMealId)?.name ?? "";

  function handleScopeChange(value: string) {
    if (value === "day") {
      setScope("day");
      setError(null);
      return;
    }
    if (value.startsWith("meal:")) {
      const id = Number(value.slice("meal:".length));
      if (Number.isFinite(id)) {
        setScope("meal");
        setCopyMealId(id);
        setError(null);
      }
    }
  }

  async function handleCopy() {
    if (saving) {
      return;
    }
    setError(null);
    if (!isValidIsoDate(targetDate)) {
      setError("Избери валидна целева дата.");
      return;
    }
    if (targetDate === sourceDate) {
      setError("Целевата дата трябва да е различна от изходната.");
      return;
    }
    if (scope === "meal" && !mealSlots.some((slot) => slot.id === copyMealId)) {
      setError("Избери валидно хранене.");
      return;
    }
    if (sourceCount === 0) {
      setError("Няма записи за копиране в избрания обхват.");
      return;
    }

    setSaving(true);
    try {
      const changes = await copyDiaryEntries(
        sourceDate,
        targetDate,
        scope,
        scope === "meal" ? copyMealId : undefined,
      );
      if (changes === 0) {
        setError("Няма записи за копиране в избрания обхват.");
        return;
      }
      invalidate();
      onCopied(changes, targetDate);
      onOpenChange(false);
    } catch (err: unknown) {
      setError(`Копирането не беше успешно: ${errorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Копиране на записи"
      description="Копирай избраните записи в друг ден. Стойностите се копират точно както са записани."
    >
      <p className="text-sm leading-6 text-ink/60">
        Изходен ден: <strong className="text-ink">{formatDisplayDate(sourceDate)}</strong>
        {scope === "meal" && selectedMealName !== "" ? ` · ${selectedMealName}` : ""}
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Обхват">
          <Select value={scopeValue} onChange={(event) => handleScopeChange(event.target.value)}>
            <option value="day">Целият ден (всички хранения)</option>
            {mealSlots.map((slot) => (
              <option key={slot.id} value={`meal:${slot.id}`}>
                Само {slot.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Копирай в дата">
          <Input
            type="date"
            value={targetDate}
            onChange={(event) => setTargetDate(event.target.value)}
          />
        </Field>
      </div>

      <p className="mt-3 text-xs leading-5 text-ink/45">
        Брой записи за копиране: <strong className="text-ink">{sourceCount}</strong>. Записите се
        добавят към целевата дата и не заменят съществуващите.
      </p>

      {sourceCount === 0 ? (
        <div className="mt-3">
          <Alert tone="warning">Няма записи за копиране в избрания обхват.</Alert>
        </div>
      ) : null}

      {error ? (
        <div className="mt-3">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Отказ
        </Button>
        <Button onClick={() => void handleCopy()} disabled={saving || sourceCount === 0}>
          {saving ? "Копиране…" : "Копирай"}
        </Button>
      </div>
    </AppDialog>
  );
}
