import { Calculator, LoaderCircle, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Alert, AppDialog, Button, Field, Input } from "../../components/ui";
import { useDbInvalidate } from "../../db/hooks";
import { saveOwnFood } from "./foodsDb";
import {
  convertKjToKcal,
  convertPerServingToPer100gDraft,
  createOwnServingDraft,
  errorMessage,
  numberInputValue,
  type OwnFoodDraft,
  type OwnFoodErrors,
  type OwnServingDraft,
  ownFoodMismatchWarningFromDraft,
  type PerServingConversionDraft,
  type PerServingConversionErrors,
  validateOwnFoodDraft,
} from "./foodsLogic";

const EMPTY_PER_SERVING: PerServingConversionDraft = {
  kcal: "",
  protein: "",
  carbs: "",
  fat: "",
  fiber: "",
  servingGrams: "",
};

export function OwnFoodFormDialog({
  editingFoodId,
  initialDraft,
  onClose,
  onSaved,
}: {
  editingFoodId: number | null;
  initialDraft: OwnFoodDraft;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const invalidate = useDbInvalidate();
  const [draft, setDraft] = useState<OwnFoodDraft>(initialDraft);
  const [errors, setErrors] = useState<OwnFoodErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [kjInput, setKjInput] = useState("");
  const [kjError, setKjError] = useState<string | null>(null);
  const [kjNotice, setKjNotice] = useState<string | null>(null);

  const [perServing, setPerServing] = useState<PerServingConversionDraft>(EMPTY_PER_SERVING);
  const [perServingErrors, setPerServingErrors] = useState<PerServingConversionErrors>({});
  const [perServingNotice, setPerServingNotice] = useState<string | null>(null);

  const mismatchWarning = ownFoodMismatchWarningFromDraft(draft);

  function update(patch: Partial<OwnFoodDraft>) {
    setDraft((previous) => ({ ...previous, ...patch }));
    setErrors({});
    setSubmitError(null);
  }

  function updateServing(key: string, patch: Partial<OwnServingDraft>) {
    setDraft((previous) => ({
      ...previous,
      servings: previous.servings.map((serving) =>
        serving.key === key ? { ...serving, ...patch } : serving,
      ),
    }));
    setErrors({});
    setSubmitError(null);
  }

  function addServing() {
    setDraft((previous) => ({
      ...previous,
      servings: [
        ...previous.servings,
        createOwnServingDraft(!previous.servings.some((serving) => serving.isDefault)),
      ],
    }));
    setErrors({});
  }

  function removeServing(key: string) {
    setDraft((previous) => {
      const remaining = previous.servings.filter((serving) => serving.key !== key);
      if (remaining.length > 0 && !remaining.some((serving) => serving.isDefault)) {
        remaining[0] = { ...remaining[0], isDefault: true };
      }
      return { ...previous, servings: remaining };
    });
    setErrors({});
  }

  function setDefaultServing(key: string) {
    setDraft((previous) => ({
      ...previous,
      servings: previous.servings.map((serving) => ({
        ...serving,
        isDefault: serving.key === key,
      })),
    }));
  }

  function updatePerServing(patch: Partial<PerServingConversionDraft>) {
    setPerServing((previous) => ({ ...previous, ...patch }));
    setPerServingErrors({});
    setPerServingNotice(null);
  }

  function handleKjConversion() {
    const result = convertKjToKcal(kjInput);
    if (result.error || result.kcal == null) {
      setKjError(result.error ?? "Невалидна стойност.");
      setKjNotice(null);
      return;
    }
    setKjError(null);
    update({ kcal: numberInputValue(result.kcal) });
    setKjNotice(
      `Изчислено: ${kjInput.trim()} kJ ÷ 4,184 = ${numberInputValue(result.kcal)} kcal за 100 г. Записано е в полето за калории.`,
    );
  }

  function handlePerServingConversion() {
    const result = convertPerServingToPer100gDraft(perServing);
    setPerServingErrors(result.errors);
    if (!result.values) {
      setPerServingNotice(null);
      return;
    }
    update({
      kcal: numberInputValue(result.values.kcal_100g),
      protein: numberInputValue(result.values.protein_100g),
      carbs: numberInputValue(result.values.carbs_100g),
      fat: numberInputValue(result.values.fat_100g),
      fiber: numberInputValue(result.values.fiber_100g),
    });
    setPerServingNotice(
      "Стойностите за 100 г са попълнени от стойностите за порция. Провери ги преди да запазиш.",
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateOwnFoodDraft(draft);
    setErrors(result.errors);
    if (!result.values) {
      setSubmitError("Провери отбелязаните полета.");
      return;
    }
    setSubmitError(null);
    setSaving(true);
    try {
      await saveOwnFood({ foodId: editingFoodId, values: result.values });
      invalidate();
      onSaved(
        editingFoodId == null
          ? `Храната „${result.values.name}“ е добавена в собствените храни.`
          : `Храната „${result.values.name}“ е обновена.`,
      );
      onClose();
    } catch (cause) {
      setSubmitError(errorMessage(cause));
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
      title={editingFoodId == null ? "Нова храна" : "Редакция на храна"}
      description={
        editingFoodId == null
          ? "Въведи стойностите от етикета за 100 г. Баркодът е само идентификатор и не съдържа калории или макроси."
          : "Промените не засягат вече записаните стойности в дневника."
      }
      wide
    >
      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Име *" error={errors.name} className="sm:col-span-2">
            <Input
              value={draft.name}
              onChange={(event) => update({ name: event.target.value })}
              placeholder="Например Домашно кисело мляко"
            />
          </Field>
          <Field label="Марка">
            <Input
              value={draft.brand}
              onChange={(event) => update({ brand: event.target.value })}
              placeholder="По избор"
            />
          </Field>
          <Field label="Баркод">
            <Input
              value={draft.barcode}
              onChange={(event) => update({ barcode: event.target.value })}
              inputMode="numeric"
              placeholder="По избор"
            />
          </Field>
          <Field label="Категория">
            <Input
              value={draft.category}
              onChange={(event) => update({ category: event.target.value })}
              placeholder="По избор"
            />
          </Field>
          <Field label="Алтернативни имена" hint="Разделяй със запетая — използват се при търсене.">
            <Input
              value={draft.aliases}
              onChange={(event) => update({ aliases: event.target.value })}
              placeholder="Например кисело мляко, йогурт"
            />
          </Field>
        </div>

        <div>
          <h3 className="font-display text-xl font-semibold">Стойности за 100 г</h3>
          <p className="mt-1 text-xs leading-5 text-ink/50">
            Остави празно, ако стойността липсва на етикета — ще остане „—“ и няма да се третира
            като 0.
          </p>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Калории за 100 г (kcal) *" error={errors.kcal}>
              <Input
                inputMode="decimal"
                value={draft.kcal}
                onChange={(event) => update({ kcal: event.target.value })}
                placeholder="Например 250"
              />
            </Field>
            <div className="rounded-2xl border border-ink/10 bg-canvas/60 p-3">
              <Field label="Енергия от етикета в kJ (по избор)" error={kjError ?? undefined}>
                <Input
                  inputMode="decimal"
                  value={kjInput}
                  onChange={(event) => {
                    setKjInput(event.target.value);
                    setKjError(null);
                    setKjNotice(null);
                  }}
                  placeholder="Например 1046"
                />
              </Field>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={handleKjConversion}>
                  <Calculator className="size-4" aria-hidden="true" />
                  Изчисли kcal (÷ 4,184)
                </Button>
              </div>
              {kjNotice ? <p className="mt-2 text-xs leading-5 text-ink/55">{kjNotice}</p> : null}
            </div>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field label="Протеин (г)" error={errors.protein}>
              <Input
                inputMode="decimal"
                value={draft.protein}
                onChange={(event) => update({ protein: event.target.value })}
              />
            </Field>
            <Field label="Въглехидрати (г)" error={errors.carbs}>
              <Input
                inputMode="decimal"
                value={draft.carbs}
                onChange={(event) => update({ carbs: event.target.value })}
              />
            </Field>
            <Field label="Мазнини (г)" error={errors.fat}>
              <Input
                inputMode="decimal"
                value={draft.fat}
                onChange={(event) => update({ fat: event.target.value })}
              />
            </Field>
            <Field label="Фибри (г)" error={errors.fiber}>
              <Input
                inputMode="decimal"
                value={draft.fiber}
                onChange={(event) => update({ fiber: event.target.value })}
              />
            </Field>
            <Field label="Захари (г)" error={errors.sugars}>
              <Input
                inputMode="decimal"
                value={draft.sugars}
                onChange={(event) => update({ sugars: event.target.value })}
              />
            </Field>
            <Field label="Натрий (мг)" error={errors.sodium}>
              <Input
                inputMode="decimal"
                value={draft.sodium}
                onChange={(event) => update({ sodium: event.target.value })}
              />
            </Field>
            <Field label="Сол (г)" error={errors.salt}>
              <Input
                inputMode="decimal"
                value={draft.salt}
                onChange={(event) => update({ salt: event.target.value })}
              />
            </Field>
          </div>

          {mismatchWarning ? (
            <div className="mt-3">
              <Alert tone="warning">{mismatchWarning}</Alert>
            </div>
          ) : null}
        </div>

        <details className="rounded-2xl border border-ink/10 bg-canvas/60 p-4">
          <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink">
            Помощник: стойности „за порция“ → „за 100 г“
          </summary>
          <p className="mt-1 text-xs leading-5 text-ink/50">
            Въведи стойностите от етикета за една порция и нейния грамаж. Превръщането се извършва
            само след натискане на бутона.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field label="Грамаж на порцията (г)" error={perServingErrors.servingGrams}>
              <Input
                inputMode="decimal"
                value={perServing.servingGrams}
                onChange={(event) => updatePerServing({ servingGrams: event.target.value })}
                placeholder="Например 50"
              />
            </Field>
            <Field label="Калории за порция" error={perServingErrors.kcal}>
              <Input
                inputMode="decimal"
                value={perServing.kcal}
                onChange={(event) => updatePerServing({ kcal: event.target.value })}
              />
            </Field>
            <Field label="Протеин за порция (г)" error={perServingErrors.protein}>
              <Input
                inputMode="decimal"
                value={perServing.protein}
                onChange={(event) => updatePerServing({ protein: event.target.value })}
              />
            </Field>
            <Field label="Въглехидрати за порция (г)" error={perServingErrors.carbs}>
              <Input
                inputMode="decimal"
                value={perServing.carbs}
                onChange={(event) => updatePerServing({ carbs: event.target.value })}
              />
            </Field>
            <Field label="Мазнини за порция (г)" error={perServingErrors.fat}>
              <Input
                inputMode="decimal"
                value={perServing.fat}
                onChange={(event) => updatePerServing({ fat: event.target.value })}
              />
            </Field>
            <Field label="Фибри за порция (г)" error={perServingErrors.fiber}>
              <Input
                inputMode="decimal"
                value={perServing.fiber}
                onChange={(event) => updatePerServing({ fiber: event.target.value })}
              />
            </Field>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={handlePerServingConversion}>
              <Calculator className="size-4" aria-hidden="true" />
              Превърни в стойности за 100 г
            </Button>
          </div>
          {perServingNotice ? (
            <p className="mt-2 text-xs leading-5 text-ink/55">{perServingNotice}</p>
          ) : null}
        </details>

        <div>
          <h3 className="font-display text-xl font-semibold">Порции</h3>
          <p className="mt-1 text-xs leading-5 text-ink/50">
            По избор. Например „филия“ = 30 г. При запис в дневника можеш да избереш порция и
            количество.
          </p>
          {draft.servings.length === 0 ? (
            <p className="mt-2 text-sm text-ink/50">Още няма добавени порции.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {draft.servings.map((serving, index) => (
                <li key={serving.key} className="rounded-2xl border border-ink/10 bg-canvas/60 p-3">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-end">
                    <Field label={`Име на порция ${index + 1}`}>
                      <Input
                        value={serving.label}
                        onChange={(event) =>
                          updateServing(serving.key, { label: event.target.value })
                        }
                        placeholder="Например филия"
                      />
                    </Field>
                    <Field label="Грамаж (г)">
                      <Input
                        inputMode="decimal"
                        value={serving.grams}
                        onChange={(event) =>
                          updateServing(serving.key, { grams: event.target.value })
                        }
                      />
                    </Field>
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                      <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-2 text-xs font-semibold text-ink/65">
                        <input
                          type="radio"
                          name="own-default-serving"
                          checked={serving.isDefault}
                          onChange={() => setDefaultServing(serving.key)}
                          className="size-5 accent-forest"
                        />
                        По подразбиране
                      </label>
                      <Button
                        variant="ghost"
                        onClick={() => removeServing(serving.key)}
                        aria-label={`Премахни порция ${serving.label || index + 1}`}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        Премахни
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {errors.servings ? (
            <p className="mt-2 text-xs font-semibold text-coral">{errors.servings}</p>
          ) : null}
          <Button variant="secondary" className="mt-3" onClick={addServing}>
            <Plus className="size-4" aria-hidden="true" />
            Добави порция
          </Button>
        </div>

        {submitError ? <Alert tone="danger">{submitError}</Alert> : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={saving}>
            {saving ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}
            {editingFoodId == null ? "Създай храна" : "Запази промените"}
          </Button>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Отказ
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}
