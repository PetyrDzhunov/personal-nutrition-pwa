import { Pencil, Trash2 } from "lucide-react";
import { Badge, Button } from "../../components/ui";
import type { DiaryEntryRow } from "../../db/models";
import { formatNutrient } from "../../lib/nutrition";
import { ENTRY_TYPE_LABEL, formatAmount } from "./logic";

type EntryRowProps = {
  entry: DiaryEntryRow;
  onEdit: (entry: DiaryEntryRow) => void;
  onDelete: (entry: DiaryEntryRow) => void;
};

export function EntryRow({ entry, onEdit, onDelete }: EntryRowProps) {
  const amounts =
    entry.grams != null
      ? `${formatAmount(entry.grams, 1, "г")}${
          entry.servings !== 1 ? ` · ${formatAmount(entry.servings, 2, "порц.")}` : ""
        }`
      : formatAmount(entry.servings, 2, "порц.");

  return (
    <article className="rounded-2xl border border-ink/10 bg-white/55 p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="break-words font-semibold">{entry.label}</h3>
            <Badge tone={entry.source_type === "quick_add" ? "coral" : "neutral"}>
              {ENTRY_TYPE_LABEL[entry.source_type]}
            </Badge>
          </div>
          {entry.details ? (
            <p className="mt-1 break-words text-xs leading-5 text-ink/55">{entry.details}</p>
          ) : null}
          <p className="mt-1 text-xs font-semibold text-ink/60">{amounts}</p>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" onClick={() => onEdit(entry)}>
            <Pencil className="size-4" aria-hidden="true" />
            Редактирай
          </Button>
          <Button variant="ghost" onClick={() => onDelete(entry)}>
            <Trash2 className="size-4" aria-hidden="true" />
            Изтрий
          </Button>
        </div>
      </div>

      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink/60">
        <span>
          Калории <strong className="text-ink">{formatNutrient(entry.kcal, 1)} kcal</strong>
        </span>
        <span>Протеин {formatAmount(entry.protein_g, 1, "г")}</span>
        <span>Въглехидрати {formatAmount(entry.carbs_g, 1, "г")}</span>
        <span>Мазнини {formatAmount(entry.fat_g, 1, "г")}</span>
        <span>Фибри {formatAmount(entry.fiber_g, 1, "г")}</span>
        <span>Захари {formatAmount(entry.sugars_g, 1, "г")}</span>
        <span>Натрий {formatAmount(entry.sodium_mg, 1, "мг")}</span>
      </p>
    </article>
  );
}
