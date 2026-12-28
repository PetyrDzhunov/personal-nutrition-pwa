import { Copy, Plus, Zap } from "lucide-react";
import { Button, Panel } from "../../components/ui";
import type { DiaryEntryRow, MealSlotRow } from "../../db/models";
import { formatNutrient } from "../../lib/nutrition";
import { EntryRow } from "./EntryRow";
import { totalsFromEntries } from "./logic";

type MealCardProps = {
  slot: MealSlotRow;
  entries: DiaryEntryRow[];
  onAddFood: (mealId: number) => void;
  onQuickAdd: (mealId: number) => void;
  onCopy: (mealId: number) => void;
  onEdit: (entry: DiaryEntryRow) => void;
  onDelete: (entry: DiaryEntryRow) => void;
};

export function MealCard({
  slot,
  entries,
  onAddFood,
  onQuickAdd,
  onCopy,
  onEdit,
  onDelete,
}: MealCardProps) {
  const totals = totalsFromEntries(entries);

  return (
    <section aria-label={`Хранене: ${slot.name}`}>
      <Panel className="h-full">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-semibold">{slot.name}</h2>
            <p className="mt-1 text-sm text-ink/55">
              {entries.length === 0
                ? "Няма записи"
                : `${formatNutrient(totals.kcal, 0)} kcal · ${entries.length} ${
                    entries.length === 1 ? "запис" : "записа"
                  }`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => onAddFood(slot.id)}>
              <Plus className="size-4" aria-hidden="true" />
              Добави храна
            </Button>
            <Button variant="secondary" onClick={() => onQuickAdd(slot.id)}>
              <Zap className="size-4" aria-hidden="true" />
              Quick Add
            </Button>
            <Button variant="secondary" onClick={() => onCopy(slot.id)}>
              <Copy className="size-4" aria-hidden="true" />
              Копирай
            </Button>
          </div>
        </div>

        {entries.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-dashed border-ink/15 bg-canvas/50 px-4 py-5 text-center text-sm leading-6 text-ink/50">
            Няма записи в това хранене. Добави храна, рецепта, ястие или използвай Quick Add.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {entries.map((entry) => (
              <li key={entry.id}>
                <EntryRow entry={entry} onEdit={onEdit} onDelete={onDelete} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </section>
  );
}
