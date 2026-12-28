import { ClipboardCopy, Eraser, Plus, RefreshCw, Trash, X } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import {
  Alert,
  AppDialog,
  Button,
  EmptyState,
  Field,
  Input,
  Panel,
  Textarea,
} from "../../components/ui";
import { parseNumberInput } from "../../db/hooks";
import type { GroceryItemRow } from "../../db/models";
import { cn } from "../../lib/cn";
import {
  formatGroceryListText,
  formatGroceryQuantity,
  groupGroceryRowsByUnit,
  normalizeGroceryUnit,
} from "./calculations";
import { copyTextToClipboard } from "./clipboard";
import type { ManualGroceryInput } from "./plannerData";

type StatusMessage = {
  tone: "info" | "warning" | "danger";
  text: string;
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function unitHeading(unit: string | null): string {
  if (!unit) {
    return "Без мерна единица";
  }
  if (normalizeGroceryUnit(unit) === "г") {
    return "В грамове (г)";
  }
  return `Мярка: ${unit}`;
}

export function GroceryPanel({
  weekRangeLabel,
  items,
  onRebuild,
  onToggle,
  onDelete,
  onAddManual,
  onClearChecked,
}: {
  weekRangeLabel: string;
  items: readonly GroceryItemRow[];
  onRebuild: () => Promise<void>;
  onToggle: (id: number, checked: boolean) => Promise<void>;
  onDelete: (item: GroceryItemRow) => Promise<void>;
  onAddManual: (input: ManualGroceryInput) => Promise<void>;
  onClearChecked: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<"rebuild" | "copy" | "clear" | "add" | null>(null);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const [fallbackText, setFallbackText] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [quantityText, setQuantityText] = useState("");
  const [unitText, setUnitText] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    if (!status) {
      return;
    }
    const timeout = window.setTimeout(
      () => setStatus(null),
      status.tone === "danger" ? 8000 : 5000,
    );
    return () => window.clearTimeout(timeout);
  }, [status]);

  const grouped = useMemo(() => {
    const groups = groupGroceryRowsByUnit(items);
    return groups.map((group) => ({
      ...group,
      rows: [...group.rows].sort((a, b) => a.name.localeCompare(b.name, "bg-BG") || a.id - b.id),
    }));
  }, [items]);

  const sortedForCopy = useMemo(() => grouped.flatMap((group) => group.rows), [grouped]);
  const checkedCount = items.filter((item) => item.checked === 1).length;
  const isEmpty = items.length === 0;

  async function handleRebuild() {
    setBusy("rebuild");
    setStatus(null);
    try {
      await onRebuild();
      setStatus({ tone: "info", text: "Списъкът е обновен от съставките на плана." });
    } catch (error) {
      setStatus({
        tone: "danger",
        text: errorMessage(error, "Не успяхме да обновим списъка. Опитай отново."),
      });
    } finally {
      setBusy(null);
    }
  }

  async function handleCopy() {
    if (sortedForCopy.length === 0) {
      setStatus({ tone: "warning", text: "Списъкът е празен — няма какво да копираш." });
      return;
    }
    setBusy("copy");
    setStatus(null);
    const text = formatGroceryListText(`Списък за пазаруване — ${weekRangeLabel}`, sortedForCopy);
    const result = await copyTextToClipboard(text);
    if (result === "copied") {
      setStatus({ tone: "info", text: "Списъкът е копиран в клипборда." });
    } else {
      setFallbackText(text);
      setStatus({
        tone: "warning",
        text: "Браузърът не разреши автоматично копиране. Копирай текста ръчно от диалога.",
      });
    }
    setBusy(null);
  }

  async function handleToggle(item: GroceryItemRow, checked: boolean) {
    setPendingId(item.id);
    try {
      await onToggle(item.id, checked);
    } catch (error) {
      setStatus({
        tone: "danger",
        text: errorMessage(error, "Не успяхме да запазим отметката. Опитай отново."),
      });
    } finally {
      setPendingId(null);
    }
  }

  async function handleDelete(item: GroceryItemRow) {
    setPendingId(item.id);
    try {
      await onDelete(item);
    } catch (error) {
      setStatus({
        tone: "danger",
        text: errorMessage(error, "Не успяхме да изтрием артикула. Опитай отново."),
      });
    } finally {
      setPendingId(null);
    }
  }

  async function handleClearChecked() {
    setBusy("clear");
    setStatus(null);
    try {
      await onClearChecked();
      setStatus({ tone: "info", text: "Отметките са изчистени." });
    } catch (error) {
      setStatus({
        tone: "danger",
        text: errorMessage(error, "Не успяхме да изчистим отметките. Опитай отново."),
      });
    } finally {
      setBusy(null);
    }
  }

  async function handleAddManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAddError(null);
    const trimmedName = name.trim();
    if (trimmedName === "") {
      setAddError("Въведи име на артикул.");
      return;
    }
    let quantity: number | null = null;
    if (quantityText.trim() !== "") {
      const parsed = parseNumberInput(quantityText);
      if (parsed == null || parsed <= 0) {
        setAddError("Количеството трябва да е положително число (или го остави празно).");
        return;
      }
      quantity = parsed;
    }
    const unit = unitText.trim() === "" ? null : unitText.trim();
    setBusy("add");
    try {
      await onAddManual({ name: trimmedName, quantity, unit });
      setName("");
      setQuantityText("");
      setUnitText("");
      setStatus({ tone: "info", text: `„${trimmedName}“ е добавен в списъка.` });
    } catch (error) {
      setAddError(errorMessage(error, "Не успяхме да добавим артикула. Опитай отново."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Panel className="mb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">
            От плана към магазина
          </p>
          <h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">
            Списък за пазаруване
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-ink/55">
            Съставките от рецептите в тази седмица, съобразени с броя порции. Ръчните артикули се
            пазят при обновяване, а отметките — по име и мярка.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void handleRebuild()} disabled={busy !== null}>
            <RefreshCw
              className={cn("size-4", busy === "rebuild" ? "animate-spin" : "")}
              aria-hidden="true"
            />
            {busy === "rebuild" ? "Обновяване…" : "Обнови списъка"}
          </Button>
          <Button
            variant="secondary"
            onClick={() => void handleCopy()}
            disabled={busy !== null || isEmpty}
          >
            <ClipboardCopy className="size-4" aria-hidden="true" />
            Копирай
          </Button>
        </div>
      </div>

      {status ? (
        <div className="mt-3">
          <Alert tone={status.tone}>
            <span className="flex items-start justify-between gap-2">
              <span>{status.text}</span>
              <button
                type="button"
                onClick={() => setStatus(null)}
                aria-label="Скрий съобщението"
                className="-my-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-full text-ink/50 transition hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </span>
          </Alert>
        </div>
      ) : null}

      {isEmpty ? (
        <div className="mt-4">
          <EmptyState
            title="Списъкът за пазаруване е празен"
            description="Добави рецепти в плана или ръчен артикул по-долу. Списъкът се изгражда автоматично от съставките на планираните рецепти, съобразени с броя порции."
          />
        </div>
      ) : (
        <>
          <div className="mt-4 space-y-4">
            {grouped.map((group) => (
              <section key={group.key || "no-unit"} aria-label={unitHeading(group.unit)}>
                <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-ink/45">
                  {unitHeading(group.unit)}
                </h3>
                <ul className="mt-2 grid gap-2 md:grid-cols-2">
                  {group.rows.map((item) => {
                    const checked = item.checked === 1;
                    const pending = pendingId === item.id || busy !== null;
                    const quantityLabel = formatGroceryQuantity(item.quantity, item.unit);
                    return (
                      <li
                        key={item.id}
                        className="flex items-center gap-2 rounded-2xl border border-ink/10 bg-white/55 p-2 pl-3"
                      >
                        <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={pending}
                            onChange={(event) => void handleToggle(item, event.target.checked)}
                            aria-label={`Закупено: ${item.name}`}
                            className="size-5 shrink-0 accent-[color:var(--color-forest)]"
                          />
                          <span className="min-w-0">
                            <span
                              className={cn(
                                "block break-words text-sm font-semibold",
                                checked ? "text-ink/45 line-through" : "text-ink",
                              )}
                            >
                              {item.name}
                            </span>
                            {quantityLabel ? (
                              <span
                                className={cn(
                                  "block text-xs",
                                  checked ? "text-ink/35" : "text-ink/55",
                                )}
                              >
                                {quantityLabel}
                              </span>
                            ) : null}
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => void handleDelete(item)}
                          disabled={pending}
                          aria-label={`Изтрий ${item.name} от списъка`}
                          title="Изтрий"
                          className="grid size-11 shrink-0 place-items-center rounded-full text-ink/45 transition hover:bg-coral/10 hover:text-coral focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral disabled:opacity-40"
                        >
                          <Trash className="size-4" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-ink/50">
              Отметнати {checkedCount} от {items.length}.
            </p>
            <Button
              variant="ghost"
              onClick={() => void handleClearChecked()}
              disabled={checkedCount === 0 || busy !== null}
            >
              <Eraser className="size-4" aria-hidden="true" />
              Изчисти отметките
            </Button>
          </div>
        </>
      )}

      <form
        className="mt-5 rounded-3xl border border-ink/10 bg-canvas/50 p-4"
        onSubmit={handleAddManual}
        noValidate
      >
        <h3 className="font-display text-xl font-semibold">Ръчен артикул</h3>
        <p className="mt-1 text-xs leading-5 text-ink/50">
          Например „Сол“ — 500 г, или „Торбички“ — 1 бр. Количеството и мярката са по избор.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_7rem]">
          <Field label="Име на артикул">
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="напр. Сол"
              maxLength={120}
              autoComplete="off"
            />
          </Field>
          <Field label="Количество (по избор)">
            <Input
              value={quantityText}
              onChange={(event) => setQuantityText(event.target.value)}
              inputMode="decimal"
              placeholder="напр. 500"
              autoComplete="off"
            />
          </Field>
          <Field label="Мярка (по избор)">
            <Input
              value={unitText}
              onChange={(event) => setUnitText(event.target.value)}
              placeholder="г, бр., мл"
              maxLength={20}
              autoComplete="off"
            />
          </Field>
        </div>
        {addError ? (
          <p className="mt-2 text-xs font-semibold text-coral" role="alert">
            {addError}
          </p>
        ) : null}
        <div className="mt-3">
          <Button type="submit" disabled={busy !== null}>
            <Plus className="size-4" aria-hidden="true" />
            {busy === "add" ? "Добавяне…" : "Добави артикул"}
          </Button>
        </div>
      </form>

      {fallbackText != null ? (
        <AppDialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setFallbackText(null);
            }
          }}
          title="Копирай текста ръчно"
          description="Браузърът не разреши автоматично копиране в клипборда. Маркирай текста по-долу и го копирай ръчно."
        >
          <Textarea
            readOnly
            value={fallbackText}
            rows={10}
            aria-label="Текст на списъка за пазаруване"
            onFocus={(event) => event.currentTarget.select()}
            className="font-mono text-xs"
          />
          <div className="mt-4 flex justify-end">
            <Button variant="secondary" onClick={() => setFallbackText(null)}>
              Затвори
            </Button>
          </div>
        </AppDialog>
      ) : null}
    </Panel>
  );
}
