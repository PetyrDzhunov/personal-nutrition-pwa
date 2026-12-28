import { useEffect, useState } from "react";
import { Alert, AppDialog, Button } from "../../components/ui";
import { useDbInvalidate } from "../../db/hooks";
import type { DiaryEntryRow } from "../../db/models";
import { formatDisplayDate } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";
import { deleteDiaryEntry } from "./diaryApi";
import { ENTRY_TYPE_LABEL, errorMessage, formatAmount } from "./logic";

type DeleteEntryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: DiaryEntryRow | null;
};

export function DeleteEntryDialog({ open, onOpenChange, entry }: DeleteEntryDialogProps) {
  const invalidate = useDbInvalidate();
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (open) {
      setError(null);
      setDeleting(false);
    }
  }, [open]);

  if (!entry) {
    return null;
  }

  async function handleDelete() {
    if (!entry || deleting) {
      return;
    }
    setError(null);
    setDeleting(true);
    try {
      await deleteDiaryEntry(entry.id);
      invalidate();
      onOpenChange(false);
    } catch (err: unknown) {
      setError(`Записът не беше изтрит: ${errorMessage(err)}`);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AppDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Изтриване на запис"
      description="Това действие не може да бъде отменено."
    >
      <p className="text-sm leading-6">
        Сигурно ли е, че искаш да изтриеш <strong>{entry.label}</strong> от{" "}
        {formatDisplayDate(entry.date)}?
      </p>
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink/55">
        <span>{ENTRY_TYPE_LABEL[entry.source_type]}</span>
        <span>{formatNutrient(entry.kcal, 1)} kcal</span>
        {entry.grams != null ? <span>{formatAmount(entry.grams, 1, "г")}</span> : null}
        <span>{formatAmount(entry.servings, 2, "порц.")}</span>
      </p>

      {error ? (
        <div className="mt-4">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Отказ
        </Button>
        <Button variant="danger" onClick={() => void handleDelete()} disabled={deleting}>
          {deleting ? "Изтриване…" : "Изтрий"}
        </Button>
      </div>
    </AppDialog>
  );
}
