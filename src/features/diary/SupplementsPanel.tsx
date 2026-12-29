import { useMemo, useState } from "react";
import { Alert, Badge, Button, Panel } from "../../components/ui";
import { useDbData, useDbInvalidate } from "../../db/hooks";
import {
  SUPPLEMENT_KEYS,
  SUPPLEMENT_LABELS,
  type SupplementKey,
  type SupplementLogRow,
} from "../../db/models";
import { cn } from "../../lib/cn";
import { formatDisplayDate } from "../../lib/dates";
import { errorMessage } from "./logic";
import { setSupplementTaken } from "./supplementsApi";

export function SupplementsPanel({ date }: { date: string }) {
  const invalidate = useDbInvalidate();
  const supplementsQuery = useDbData<SupplementLogRow>(
    ["diary", "supplements", date],
    "SELECT * FROM supplement_logs WHERE date = ? ORDER BY supplement_key",
    [date],
  );
  const [pending, setPending] = useState<Partial<Record<SupplementKey, boolean>>>({});
  const [savingKeys, setSavingKeys] = useState<Set<SupplementKey>>(new Set());
  const [saveError, setSaveError] = useState<string | null>(null);

  const takenKeys = useMemo(
    () => new Set((supplementsQuery.data ?? []).map((row) => row.supplement_key)),
    [supplementsQuery.data],
  );
  const takenCount = SUPPLEMENT_KEYS.filter((key) => pending[key] ?? takenKeys.has(key)).length;
  const loading = supplementsQuery.isLoading;

  async function toggle(key: SupplementKey, checked: boolean) {
    if (savingKeys.has(key)) {
      return;
    }
    setSaveError(null);
    setPending((current) => ({ ...current, [key]: checked }));
    setSavingKeys((current) => new Set(current).add(key));
    try {
      await setSupplementTaken(date, key, checked);
      await invalidate();
    } catch (err: unknown) {
      setSaveError(errorMessage(err));
    } finally {
      setSavingKeys((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
      setPending((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  }

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-coral">Добавки</p>
          <h2 className="mt-1 font-display text-2xl font-semibold">Приети за деня</h2>
          <p className="mt-1 text-sm text-ink/55">
            Отбележи приетите добавки за {formatDisplayDate(date)}.
          </p>
        </div>
        {!loading && !supplementsQuery.isError ? (
          <Badge tone={takenCount === SUPPLEMENT_KEYS.length ? "forest" : "neutral"}>
            {takenCount} от {SUPPLEMENT_KEYS.length}
          </Badge>
        ) : null}
      </div>

      {supplementsQuery.isError ? (
        <div className="mt-4 space-y-3">
          <Alert tone="danger">
            Добавките не можаха да се заредят: {errorMessage(supplementsQuery.error)}
          </Alert>
          <Button variant="secondary" onClick={() => void supplementsQuery.refetch()}>
            Опитай отново
          </Button>
        </div>
      ) : (
        <fieldset className="mt-4">
          <legend className="sr-only">Добавки за {formatDisplayDate(date)}</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {SUPPLEMENT_KEYS.map((key) => {
              const checked = pending[key] ?? takenKeys.has(key);
              const saving = savingKeys.has(key);
              return (
                <label
                  key={key}
                  className={cn(
                    "flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold transition focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-coral",
                    checked
                      ? "border-forest/40 bg-forest/10 text-ink"
                      : "border-ink/10 bg-white/60 text-ink/75 hover:border-forest/25 hover:bg-white",
                    (loading || saving) && "cursor-wait opacity-70",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={loading || saving}
                    onChange={(event) => void toggle(key, event.target.checked)}
                    className="size-5 shrink-0 accent-forest"
                  />
                  <span>{SUPPLEMENT_LABELS[key]}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      {saveError ? (
        <div className="mt-3">
          <Alert tone="danger">Отметката не беше запазена: {saveError}</Alert>
        </div>
      ) : null}
    </Panel>
  );
}
