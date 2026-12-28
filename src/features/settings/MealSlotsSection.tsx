import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  Alert,
  AppDialog,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  Panel,
} from "../../components/ui";
import { dbBatch, dbExecute, dbQuery } from "../../db/client";
import { useDbData, useDbInvalidate } from "../../db/hooks";
import type { MealSlotRow } from "../../db/models";

type MealSlotWithUsage = MealSlotRow & {
  diary_count: number;
  plan_count: number;
};

const DEFAULT_MEAL_KEYS = new Set(["breakfast", "lunch", "dinner", "snack"]);

type MealDialogState = { mode: "add" } | { mode: "rename"; slot: MealSlotRow } | null;

function createMealSlotKey(): string {
  const cryptoObject = globalThis.crypto;
  if (cryptoObject && typeof cryptoObject.randomUUID === "function") {
    return `custom-${cryptoObject.randomUUID()}`;
  }
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function MealSlotsSection() {
  const invalidate = useDbInvalidate();
  const {
    data: rows = [],
    isLoading,
    isError,
  } = useDbData<MealSlotWithUsage>(
    ["meal-slots", "with-usage"],
    `SELECT ms.*,
       (SELECT COUNT(*) FROM diary_entries de WHERE de.meal_id = ms.id) AS diary_count,
       (SELECT COUNT(*) FROM meal_plan_items mpi WHERE mpi.meal_id = ms.id) AS plan_count
     FROM meal_slots ms
     ORDER BY ms.sort_order, ms.id`,
  );

  const [dialog, setDialog] = useState<MealDialogState>(null);
  const [nameInput, setNameInput] = useState("");
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const openAdd = () => {
    setNameInput("");
    setDialogError(null);
    setDialog({ mode: "add" });
  };

  const openRename = (slot: MealSlotRow) => {
    setNameInput(slot.name);
    setDialogError(null);
    setDialog({ mode: "rename", slot });
  };

  const closeDialog = () => {
    if (busy) {
      return;
    }
    setDialog(null);
    setDialogError(null);
  };

  const handleDialogSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dialog) {
      return;
    }
    const name = nameInput.trim();
    if (name === "") {
      setDialogError("Въведи име на храненето.");
      return;
    }
    if (name.length > 60) {
      setDialogError("Името може да е до 60 знака.");
      return;
    }
    setDialogError(null);
    setBusy(true);
    try {
      if (dialog.mode === "add") {
        const maxSort = rows.reduce((max, row) => Math.max(max, row.sort_order), 0);
        const key = createMealSlotKey();
        await dbExecute("INSERT INTO meal_slots (key, name, sort_order) VALUES (?, ?, ?)", [
          key,
          name,
          maxSort + 10,
        ]);
      } else {
        await dbExecute("UPDATE meal_slots SET name = ? WHERE id = ?", [name, dialog.slot.id]);
      }
      await invalidate();
      setDialog(null);
    } catch (error) {
      setDialogError(
        error instanceof Error ? error.message : "Храненето не можа да бъде запазено.",
      );
    } finally {
      setBusy(false);
    }
  };

  const moveSlot = async (slotId: number, direction: "up" | "down") => {
    setActionError(null);
    setBusy(true);
    try {
      const current = await dbQuery<MealSlotRow>(
        "SELECT * FROM meal_slots ORDER BY sort_order, id",
      );
      const index = current.findIndex((row) => row.id === slotId);
      const swapIndex = direction === "up" ? index - 1 : index + 1;
      if (index < 0 || swapIndex < 0 || swapIndex >= current.length) {
        return;
      }
      const reordered = [...current];
      const target = reordered[index];
      const other = reordered[swapIndex];
      if (!target || !other) {
        return;
      }
      reordered[index] = other;
      reordered[swapIndex] = target;
      await dbBatch(
        reordered.map((row, position) => ({
          sql: "UPDATE meal_slots SET sort_order = ? WHERE id = ?",
          params: [(position + 1) * 10, row.id],
        })),
      );
      await invalidate();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Редът на храненията не можа да се запази.",
      );
    } finally {
      setBusy(false);
    }
  };

  const deleteSlot = async (slot: MealSlotWithUsage) => {
    setActionError(null);
    if (DEFAULT_MEAL_KEYS.has(slot.key)) {
      setActionError(
        `Храненето „${slot.name}“ е стандартно и не може да бъде изтрито. Можеш да го преименуваш и преподредиш.`,
      );
      return;
    }
    setBusy(true);
    try {
      const result = await dbExecute(
        `DELETE FROM meal_slots
         WHERE id = ?
           AND NOT EXISTS (SELECT 1 FROM diary_entries WHERE meal_id = ?)
           AND NOT EXISTS (SELECT 1 FROM meal_plan_items WHERE meal_id = ?)`,
        [slot.id, slot.id, slot.id],
      );
      if (result.changes === 0) {
        await invalidate();
        setActionError(
          `Храненето „${slot.name}“ не може да бъде изтрито, защото се използва в дневника или в седмичния план.`,
        );
        return;
      }
      await invalidate();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Храненето не можа да бъде изтрито.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Panel>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">Хранения</p>
            <h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">
              Хранения в дневника
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-ink/55">
              Подреди храненията така, както ти е удобно. Стандартните четири хранения могат да се
              преименуват и преподреждат, но не и да се изтриват.
            </p>
          </div>
          <Button onClick={openAdd} disabled={busy} className="w-full sm:w-auto">
            <Plus className="size-4" aria-hidden="true" />
            Добави хранене
          </Button>
        </div>

        {actionError ? (
          <div className="mt-4">
            <Alert tone="danger">{actionError}</Alert>
          </div>
        ) : null}

        {isLoading ? (
          <p className="mt-5 text-sm text-ink/55">Зареждам храненията…</p>
        ) : isError ? (
          <div className="mt-5">
            <Alert tone="danger">
              Храненията не можаха да се заредят. Презареди страницата и опитай отново.
            </Alert>
          </div>
        ) : rows.length === 0 ? (
          <div className="mt-5">
            <EmptyState
              title="Няма хранения"
              description="Добави първото си хранене, за да можеш да записваш храна в дневника."
            >
              <Button onClick={openAdd} disabled={busy}>
                <Plus className="size-4" aria-hidden="true" />
                Добави хранене
              </Button>
            </EmptyState>
          </div>
        ) : (
          <ul className="mt-5 space-y-3">
            {rows.map((slot, index) => {
              const isDefault = DEFAULT_MEAL_KEYS.has(slot.key);
              const diaryCount = Number(slot.diary_count);
              const planCount = Number(slot.plan_count);
              const usageParts: string[] = [];
              if (diaryCount > 0) {
                usageParts.push(`${diaryCount} в дневника`);
              }
              if (planCount > 0) {
                usageParts.push(`${planCount} в плана`);
              }
              return (
                <li
                  key={slot.id}
                  className="rounded-2xl border border-ink/10 bg-white/50 p-3 sm:p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-bold sm:text-base">{slot.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        {isDefault ? (
                          <Badge>Стандартно</Badge>
                        ) : (
                          <Badge tone="forest">Собствено</Badge>
                        )}
                        {usageParts.length > 0 ? (
                          <span className="text-xs text-ink/50">
                            Използва се: {usageParts.join(", ")}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      className="size-11 px-0"
                      aria-label={`Премести „${slot.name}“ нагоре`}
                      title="Нагоре"
                      disabled={busy || index === 0}
                      onClick={() => void moveSlot(slot.id, "up")}
                    >
                      <ArrowUp className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="secondary"
                      className="size-11 px-0"
                      aria-label={`Премести „${slot.name}“ надолу`}
                      title="Надолу"
                      disabled={busy || index === rows.length - 1}
                      onClick={() => void moveSlot(slot.id, "down")}
                    >
                      <ArrowDown className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="secondary"
                      className="px-3"
                      onClick={() => openRename(slot)}
                      disabled={busy}
                      aria-label={`Преименувай „${slot.name}“`}
                    >
                      <Pencil className="size-4" aria-hidden="true" />
                      Преименувай
                    </Button>
                    <Button
                      variant="ghost"
                      className="px-3 text-coral hover:bg-coral/10 hover:text-coral"
                      onClick={() => void deleteSlot(slot)}
                      disabled={busy || isDefault}
                      title={
                        isDefault
                          ? "Стандартните хранения не могат да бъдат изтрити."
                          : "Изтрий храненето"
                      }
                      aria-label={`Изтрий „${slot.name}“`}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      Изтрий
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <p className="mt-4 text-xs leading-5 text-ink/45">
          Собствено хранене, което вече се използва в дневника или в седмичния план, не може да бъде
          изтрито. Преименуването и подредбата не засягат старите записи.
        </p>
      </Panel>

      <AppDialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog();
          }
        }}
        title={dialog?.mode === "rename" ? "Преименувай хранене" : "Ново хранене"}
        description={
          dialog?.mode === "rename"
            ? "Новото име се показва в дневника и в седмичния план."
            : "Храненето се добавя в края на списъка. После можеш да го подредиш."
        }
      >
        <form onSubmit={handleDialogSubmit} className="space-y-4" noValidate>
          <Field
            label="Име на храненето"
            error={dialogError ?? undefined}
            hint="До 60 знака. Например: След тренировка."
          >
            <Input
              value={nameInput}
              onChange={(event) => setNameInput(event.target.value)}
              maxLength={60}
              autoComplete="off"
              placeholder="Например: След тренировка"
              autoFocus
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Запазвам…" : dialog?.mode === "rename" ? "Запази името" : "Добави"}
            </Button>
            <Button type="button" variant="secondary" onClick={closeDialog} disabled={busy}>
              Отказ
            </Button>
          </div>
        </form>
      </AppDialog>
    </>
  );
}
