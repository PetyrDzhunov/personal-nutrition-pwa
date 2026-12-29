import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AppDialog,
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  Select,
} from "../../components/ui";
import { dbQuery } from "../../db/client";
import { parseNumberInput, useDbInvalidate } from "../../db/hooks";
import {
  type FoodRow,
  type FoodServingRow,
  type MealSlotRow,
  type RecipeIngredientRow,
  type RecipeRow,
  type SavedMealItemRow,
  type SavedMealRow,
  SOURCE_LABELS,
} from "../../db/models";
import { cn } from "../../lib/cn";
import { formatDisplayDate } from "../../lib/dates";
import { searchFoods } from "../../lib/foodSearch";
import {
  formatNutrient,
  isIncompleteFood,
  type MacroValues,
  nutrientsForGrams,
  scaleNutrients,
} from "../../lib/nutrition";
import { insertDiaryEntry } from "./diaryApi";
import { type FrequentFoodRow, listFrequentFoods } from "./frequentFoods";
import {
  buildFoodEntry,
  buildRecipeEntry,
  buildSavedMealEntry,
  errorMessage,
  formatAmount,
  type NewDiaryEntry,
  per100FromFood,
  recipePerServing,
  savedMealTotals,
} from "./logic";

const TABS = [
  { value: "food", label: "Храни" },
  { value: "recipe", label: "Рецепти" },
  { value: "saved_meal", label: "Ястия" },
] as const;

type AddTab = (typeof TABS)[number]["value"];
type SourceFilter = "all" | "usda" | "off" | "user";

type FoodPreview =
  | { ok: true; nutrients: MacroValues; grams: number; servings: number; portionLabel: string }
  | { ok: false; error: string };

type AddEntryDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  date: string;
  initialMealId: number;
  mealSlots: MealSlotRow[];
  recipes: RecipeRow[];
  recipeIngredients: RecipeIngredientRow[];
  recipesLoading: boolean;
  recipesError: string | null;
  savedMeals: SavedMealRow[];
  savedMealItems: SavedMealItemRow[];
  savedMealsLoading: boolean;
  savedMealsError: string | null;
};

function NutrientLine({ values }: { values: MacroValues }) {
  return (
    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
      <span className="font-semibold text-ink">{formatNutrient(values.kcal, 1)} kcal</span>
      <span>Протеин {formatAmount(values.protein_g, 1, "г")}</span>
      <span>Въглехидрати {formatAmount(values.carbs_g, 1, "г")}</span>
      <span>Мазнини {formatAmount(values.fat_g, 1, "г")}</span>
      <span>Фибри {formatAmount(values.fiber_g, 1, "г")}</span>
      <span>Захари {formatAmount(values.sugars_g, 1, "г")}</span>
      <span>Натрий {formatAmount(values.sodium_mg, 1, "мг")}</span>
    </p>
  );
}

function FoodOptionButton({
  food,
  onSelect,
  note,
}: {
  food: FoodRow;
  onSelect: () => void;
  note?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="h-full w-full rounded-2xl border border-ink/10 bg-white/60 p-3 text-left transition hover:border-forest/30 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-semibold">{food.name}</p>
          <p className="mt-0.5 text-xs text-ink/50">
            {food.brand ?? "—"} · {SOURCE_LABELS[food.source]}
          </p>
        </div>
        <div className="text-left text-xs sm:text-right">
          <p className="font-bold text-ink">{formatNutrient(food.kcal_100g, 0)} kcal / 100 г</p>
          <p className="mt-0.5 text-ink/55">
            Б {formatAmount(food.protein_100g, 1, "г")} · В {formatAmount(food.carbs_100g, 1, "г")}{" "}
            · М {formatAmount(food.fat_100g, 1, "г")}
          </p>
        </div>
      </div>
      {isIncompleteFood(food) || note ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {isIncompleteFood(food) ? <Badge tone="sun">непълен запис</Badge> : null}
          {note}
        </div>
      ) : null}
    </button>
  );
}

export function AddEntryDialog({
  open,
  onOpenChange,
  date,
  initialMealId,
  mealSlots,
  recipes,
  recipeIngredients,
  recipesLoading,
  recipesError,
  savedMeals,
  savedMealItems,
  savedMealsLoading,
  savedMealsError,
}: AddEntryDialogProps) {
  const invalidate = useDbInvalidate();
  const servingRequestRef = useRef(0);

  const [tab, setTab] = useState<AddTab>("food");
  const [mealId, setMealId] = useState(initialMealId);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [results, setResults] = useState<FoodRow[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [frequentFoods, setFrequentFoods] = useState<FrequentFoodRow[]>([]);
  const [frequentLoading, setFrequentLoading] = useState(false);
  const [frequentError, setFrequentError] = useState<string | null>(null);
  const [selectedFood, setSelectedFood] = useState<FoodRow | null>(null);
  const [foodServings, setFoodServings] = useState<FoodServingRow[]>([]);
  const [servingsLoading, setServingsLoading] = useState(false);
  const [quantityMode, setQuantityMode] = useState<"grams" | "serving">("grams");
  const [gramsInput, setGramsInput] = useState("100");
  const [servingId, setServingId] = useState("");
  const [servingsInput, setServingsInput] = useState("1");

  const [selectedRecipeId, setSelectedRecipeId] = useState<number | null>(null);
  const [recipeServingsInput, setRecipeServingsInput] = useState("1");
  const [selectedSavedMealId, setSelectedSavedMealId] = useState<number | null>(null);
  const [savedMealServingsInput, setSavedMealServingsInput] = useState("1");

  useEffect(() => {
    if (!open) {
      return;
    }
    servingRequestRef.current += 1;
    setTab("food");
    setMealId(initialMealId);
    setError(null);
    setSaving(false);
    setSearchTerm("");
    setSourceFilter("all");
    setResults([]);
    setSearching(false);
    setSearchError(null);
    setFrequentFoods([]);
    setFrequentLoading(false);
    setFrequentError(null);
    setSelectedFood(null);
    setFoodServings([]);
    setServingsLoading(false);
    setQuantityMode("grams");
    setGramsInput("100");
    setServingId("");
    setServingsInput("1");
    setSelectedRecipeId(null);
    setRecipeServingsInput("1");
    setSelectedSavedMealId(null);
    setSavedMealServingsInput("1");
  }, [open, initialMealId]);

  useEffect(() => {
    if (!open || tab !== "food" || selectedFood) {
      return;
    }
    if (searchTerm.trim() === "") {
      setResults([]);
      setSearching(false);
      setSearchError(null);
      return;
    }
    let cancelled = false;
    setSearching(true);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      searchFoods(searchTerm, { source: sourceFilter, limit: 40 })
        .then((rows) => {
          if (!cancelled) {
            setResults(rows);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setResults([]);
            setSearchError(errorMessage(err));
          }
        })
        .finally(() => {
          if (!cancelled) {
            setSearching(false);
          }
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, tab, searchTerm, sourceFilter, selectedFood]);

  useEffect(() => {
    if (!open || tab !== "food" || selectedFood) {
      return;
    }
    let cancelled = false;
    setFrequentLoading(true);
    setFrequentError(null);
    listFrequentFoods({ source: sourceFilter })
      .then((rows) => {
        if (!cancelled) {
          setFrequentFoods(rows);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setFrequentFoods([]);
          setFrequentError(errorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setFrequentLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab, sourceFilter, selectedFood]);

  const ingredientsByRecipe = useMemo(() => {
    const map = new Map<number, RecipeIngredientRow[]>();
    for (const ingredient of recipeIngredients) {
      const list = map.get(ingredient.recipe_id);
      if (list) {
        list.push(ingredient);
      } else {
        map.set(ingredient.recipe_id, [ingredient]);
      }
    }
    return map;
  }, [recipeIngredients]);

  const itemsBySavedMeal = useMemo(() => {
    const map = new Map<number, SavedMealItemRow[]>();
    for (const item of savedMealItems) {
      const list = map.get(item.saved_meal_id);
      if (list) {
        list.push(item);
      } else {
        map.set(item.saved_meal_id, [item]);
      }
    }
    return map;
  }, [savedMealItems]);

  const selectedRecipe = recipes.find((recipe) => recipe.id === selectedRecipeId) ?? null;
  const selectedRecipePerServing = selectedRecipe
    ? recipePerServing(selectedRecipe, ingredientsByRecipe.get(selectedRecipe.id) ?? [])
    : null;
  const recipeServingsValue = parseNumberInput(recipeServingsInput);
  const recipePreview =
    selectedRecipePerServing && recipeServingsValue != null && recipeServingsValue > 0
      ? scaleNutrients(selectedRecipePerServing, recipeServingsValue)
      : null;

  const selectedSavedMeal = savedMeals.find((meal) => meal.id === selectedSavedMealId) ?? null;
  const selectedSavedMealTotals = selectedSavedMeal
    ? savedMealTotals(itemsBySavedMeal.get(selectedSavedMeal.id) ?? [])
    : null;
  const savedMealServingsValue = parseNumberInput(savedMealServingsInput);
  const savedMealPreview =
    selectedSavedMealTotals && savedMealServingsValue != null && savedMealServingsValue > 0
      ? scaleNutrients(selectedSavedMealTotals, savedMealServingsValue)
      : null;

  const foodPreview = useMemo<FoodPreview | null>(() => {
    if (!selectedFood) {
      return null;
    }
    if (quantityMode === "serving") {
      const serving = foodServings.find((row) => String(row.id) === servingId);
      if (!serving) {
        return { ok: false, error: "Избери порция от списъка." };
      }
      const count = parseNumberInput(servingsInput);
      if (count == null || count <= 0) {
        return { ok: false, error: "Въведи брой порции, по-голям от 0." };
      }
      const roundedCount = Number(count.toFixed(2));
      return {
        ok: true,
        nutrients: scaleNutrients(
          nutrientsForGrams(per100FromFood(selectedFood), serving.grams),
          roundedCount,
        ),
        grams: Number((serving.grams * roundedCount).toFixed(2)),
        servings: roundedCount,
        portionLabel: `${formatNutrient(roundedCount, 2)} × ${serving.label}`,
      };
    }
    const grams = parseNumberInput(gramsInput);
    if (grams == null || grams <= 0) {
      return { ok: false, error: "Въведи количество в грамове, по-голямо от 0." };
    }
    const roundedGrams = Number(grams.toFixed(2));
    return {
      ok: true,
      nutrients: nutrientsForGrams(per100FromFood(selectedFood), roundedGrams),
      grams: roundedGrams,
      servings: 1,
      portionLabel: `${formatNutrient(roundedGrams, 1)} г`,
    };
  }, [selectedFood, quantityMode, foodServings, servingId, servingsInput, gramsInput]);

  function selectFood(food: FoodRow) {
    const requestId = servingRequestRef.current + 1;
    servingRequestRef.current = requestId;
    setSelectedFood(food);
    setError(null);
    setFoodServings([]);
    setQuantityMode("grams");
    setGramsInput("100");
    setServingsInput("1");
    setServingId("");
    setServingsLoading(true);
    dbQuery<FoodServingRow>(
      "SELECT * FROM food_servings WHERE food_id = ? ORDER BY is_default DESC, sort_order, id",
      [food.id],
    )
      .then((rows) => {
        if (servingRequestRef.current !== requestId) {
          return;
        }
        setFoodServings(rows);
        const defaultServing = rows.find((row) => row.is_default === 1) ?? rows[0];
        if (defaultServing) {
          setQuantityMode("serving");
          setServingId(String(defaultServing.id));
        }
      })
      .catch((err: unknown) => {
        if (servingRequestRef.current !== requestId) {
          return;
        }
        setError(`Порциите не можаха да се заредят: ${errorMessage(err)}`);
      })
      .finally(() => {
        if (servingRequestRef.current === requestId) {
          setServingsLoading(false);
        }
      });
  }

  function clearSelectedFood() {
    servingRequestRef.current += 1;
    setSelectedFood(null);
    setFoodServings([]);
    setServingsLoading(false);
    setError(null);
  }

  function switchTab(nextTab: AddTab) {
    setTab(nextTab);
    setError(null);
  }

  async function saveEntry(entry: NewDiaryEntry) {
    setSaving(true);
    try {
      await insertDiaryEntry(entry);
      invalidate();
      onOpenChange(false);
    } catch (err: unknown) {
      setError(`Записът не беше запазен: ${errorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmit() {
    if (saving) {
      return;
    }
    setError(null);
    if (!mealSlots.some((slot) => slot.id === mealId)) {
      setError("Избери валидно хранене.");
      return;
    }

    if (tab === "food") {
      if (!selectedFood) {
        setError("Избери храна от списъка.");
        return;
      }
      if (!foodPreview) {
        setError("Въведи количество.");
        return;
      }
      if (!foodPreview.ok) {
        setError(foodPreview.error);
        return;
      }
      await saveEntry(
        buildFoodEntry({
          date,
          mealId,
          food: selectedFood,
          nutrients: foodPreview.nutrients,
          servings: foodPreview.servings,
          grams: foodPreview.grams,
          portionLabel: foodPreview.portionLabel,
        }),
      );
      return;
    }

    if (tab === "recipe") {
      if (!selectedRecipe || !selectedRecipePerServing) {
        setError("Избери рецепта от списъка.");
        return;
      }
      if (recipeServingsValue == null || recipeServingsValue <= 0) {
        setError("Въведи брой порции, по-голям от 0.");
        return;
      }
      await saveEntry(
        buildRecipeEntry({
          date,
          mealId,
          recipe: selectedRecipe,
          perServing: selectedRecipePerServing,
          servings: recipeServingsValue,
        }),
      );
      return;
    }

    if (!selectedSavedMeal || !selectedSavedMealTotals) {
      setError("Избери запазено ястие от списъка.");
      return;
    }
    if (savedMealServingsValue == null || savedMealServingsValue <= 0) {
      setError("Въведи брой ястия, по-голям от 0.");
      return;
    }
    await saveEntry(
      buildSavedMealEntry({
        date,
        mealId,
        meal: selectedSavedMeal,
        totals: selectedSavedMealTotals,
        servings: savedMealServingsValue,
      }),
    );
  }

  return (
    <AppDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Добавяне към дневника"
      description={`Избери храна, рецепта или запазено ястие и количество · ${formatDisplayDate(date)}`}
      wide
    >
      <div className="flex flex-wrap gap-2">
        {TABS.map((item) => (
          <Button
            key={item.value}
            variant={tab === item.value ? "primary" : "secondary"}
            aria-pressed={tab === item.value}
            onClick={() => switchTab(item.value)}
          >
            {item.label}
          </Button>
        ))}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-ink/10 bg-white/50 px-4 py-3">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">Дата</p>
          <p className="mt-1 font-semibold">{formatDisplayDate(date)}</p>
        </div>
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

      {tab === "food" ? (
        <div className="mt-4 space-y-4">
          {selectedFood ? (
            <div className="rounded-2xl border border-forest/20 bg-forest/5 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{selectedFood.name}</p>
                  <p className="mt-0.5 text-xs text-ink/55">
                    {selectedFood.brand ?? "—"} · {SOURCE_LABELS[selectedFood.source]}
                  </p>
                </div>
                <Button variant="secondary" onClick={clearSelectedFood}>
                  Друг избор
                </Button>
              </div>

              {isIncompleteFood(selectedFood) ? (
                <div className="mt-3">
                  <Alert tone="warning">
                    Непълен запис: липсващите протеин, въглехидрати и мазнини се записват като 0, а
                    липсващите фибри, захари и натрий — без стойност („—“).
                  </Alert>
                </div>
              ) : null}

              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  variant={quantityMode === "grams" ? "primary" : "secondary"}
                  aria-pressed={quantityMode === "grams"}
                  onClick={() => setQuantityMode("grams")}
                >
                  Грамове
                </Button>
                {foodServings.length > 0 ? (
                  <Button
                    variant={quantityMode === "serving" ? "primary" : "secondary"}
                    aria-pressed={quantityMode === "serving"}
                    onClick={() => setQuantityMode("serving")}
                  >
                    Порция
                  </Button>
                ) : null}
              </div>

              {servingsLoading ? (
                <p className="mt-3 text-sm text-ink/55">Зареждане на порциите…</p>
              ) : null}

              {quantityMode === "grams" || foodServings.length === 0 ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Количество (г)"
                    hint="По подразбиране 100 г. Можеш да въведеш произволен грамаж."
                  >
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={gramsInput}
                      onChange={(event) => setGramsInput(event.target.value)}
                    />
                  </Field>
                </div>
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <Field label="Порция">
                    <Select
                      value={servingId}
                      onChange={(event) => setServingId(event.target.value)}
                    >
                      {foodServings.map((serving) => (
                        <option key={serving.id} value={serving.id}>
                          {serving.label} ({formatNutrient(serving.grams, 1)} г)
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Брой порции" hint="Може дробно число, напр. 0,5.">
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={servingsInput}
                      onChange={(event) => setServingsInput(event.target.value)}
                    />
                  </Field>
                </div>
              )}

              {foodPreview ? (
                foodPreview.ok ? (
                  <div className="mt-4 rounded-2xl border border-ink/10 bg-white/60 p-3">
                    <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                      Запис за {formatNutrient(foodPreview.grams, 1)} г
                    </p>
                    <NutrientLine values={foodPreview.nutrients} />
                  </div>
                ) : (
                  <div className="mt-4">
                    <Alert tone="warning">{foodPreview.error}</Alert>
                  </div>
                )
              ) : null}
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
                <Field
                  label="Търсене на храна"
                  hint="По име, марка или баркод. Търсенето работи офлайн."
                >
                  <Input
                    type="search"
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    placeholder="Напр. овесени ядки или 3800123456789"
                    autoComplete="off"
                  />
                </Field>
                <Field label="Източник">
                  <Select
                    value={sourceFilter}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (
                        value === "all" ||
                        value === "usda" ||
                        value === "off" ||
                        value === "user"
                      ) {
                        setSourceFilter(value);
                      }
                    }}
                  >
                    <option value="all">Всички източници</option>
                    <option value="usda">{SOURCE_LABELS.usda}</option>
                    <option value="off">{SOURCE_LABELS.off}</option>
                    <option value="user">{SOURCE_LABELS.user}</option>
                  </Select>
                </Field>
              </div>

              {searchTerm.trim() === "" ? (
                <>
                  {frequentError ? (
                    <Alert tone="danger">
                      Често използваните храни не можаха да се заредят: {frequentError}
                    </Alert>
                  ) : null}
                  {frequentLoading ? (
                    <p className="text-sm text-ink/55">Зареждане на често използваните храни…</p>
                  ) : null}
                  {!frequentLoading && !frequentError && frequentFoods.length === 0 ? (
                    <EmptyState
                      title="Още няма използвани храни"
                      description="Щом запишеш храна в дневника, тя ще се появи тук за по-бърз избор. Или започни да пишеш в полето за търсене."
                    />
                  ) : null}
                  {frequentFoods.length > 0 ? (
                    <section aria-label="Често използвани храни" className="space-y-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="font-display text-lg font-semibold">Често използвани</h3>
                        <p className="text-xs text-ink/50">Избери бързо или потърси в каталога.</p>
                      </div>
                      <ul className="grid gap-2 sm:grid-cols-2">
                        {frequentFoods.map((food) => (
                          <li key={food.id}>
                            <FoodOptionButton
                              food={food}
                              onSelect={() => selectFood(food)}
                              note={
                                <Badge tone="forest">
                                  Използвана {food.usage_count}{" "}
                                  {food.usage_count === 1 ? "път" : "пъти"}
                                </Badge>
                              }
                            />
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                </>
              ) : (
                <>
                  {searchError ? (
                    <Alert tone="danger">Храните не можаха да се заредят: {searchError}</Alert>
                  ) : null}
                  {searching ? <p className="text-sm text-ink/55">Търсене…</p> : null}
                  {!searching && !searchError && results.length === 0 ? (
                    <EmptyState
                      title="Няма намерени храни"
                      description="Опитай с друго име, марка или баркод. Ако храната липсва в базата, създай я в раздел „Храни“."
                    />
                  ) : null}
                  {results.length > 0 ? (
                    <ul className="space-y-2">
                      {results.map((food) => (
                        <li key={food.id}>
                          <FoodOptionButton food={food} onSelect={() => selectFood(food)} />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              )}
            </>
          )}
        </div>
      ) : null}

      {tab === "recipe" ? (
        <div className="mt-4 space-y-4">
          {recipesError ? (
            <Alert tone="danger">Рецептите не можаха да се заредят: {recipesError}</Alert>
          ) : null}
          {recipesLoading ? <p className="text-sm text-ink/55">Зареждане на рецептите…</p> : null}
          {!recipesLoading && !recipesError && recipes.length === 0 ? (
            <EmptyState
              title="Няма рецепти"
              description="Все още няма създадени рецепти. Щом добавиш рецепта, тя ще се появи тук за записване в дневника."
            />
          ) : null}
          {recipes.length > 0 ? (
            <ul className="space-y-2">
              {recipes.map((recipe) => {
                const perServing = recipePerServing(
                  recipe,
                  ingredientsByRecipe.get(recipe.id) ?? [],
                );
                const isSelected = selectedRecipeId === recipe.id;
                return (
                  <li key={recipe.id}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setSelectedRecipeId(recipe.id);
                        setError(null);
                      }}
                      className={cn(
                        "w-full rounded-2xl border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
                        isSelected
                          ? "border-forest bg-forest/10"
                          : "border-ink/10 bg-white/60 hover:border-forest/30 hover:bg-white",
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="break-words font-semibold">{recipe.name}</p>
                          <p className="mt-0.5 text-xs text-ink/50">
                            За 1 порция · рецепта за {formatNutrient(recipe.servings_count, 2)}{" "}
                            порц.
                          </p>
                        </div>
                        <div className="text-left text-xs sm:text-right">
                          <p className="font-bold text-ink">
                            {formatNutrient(perServing.kcal, 0)} kcal
                          </p>
                          <p className="mt-0.5 text-ink/55">
                            Б {formatAmount(perServing.protein_g, 1, "г")} · В{" "}
                            {formatAmount(perServing.carbs_g, 1, "г")} · М{" "}
                            {formatAmount(perServing.fat_g, 1, "г")}
                          </p>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}

          {selectedRecipe && selectedRecipePerServing ? (
            <div className="rounded-2xl border border-forest/20 bg-forest/5 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{selectedRecipe.name}</p>
                  <p className="mt-0.5 text-xs text-ink/50">За 1 порция</p>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSelectedRecipeId(null);
                    setError(null);
                  }}
                >
                  Друг избор
                </Button>
              </div>
              <NutrientLine values={selectedRecipePerServing} />
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Брой порции" hint="Може дробно число, напр. 0,5.">
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={recipeServingsInput}
                    onChange={(event) => setRecipeServingsInput(event.target.value)}
                  />
                </Field>
              </div>
              {recipePreview ? (
                <div className="mt-3 rounded-2xl border border-ink/10 bg-white/60 p-3">
                  <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                    Запис в дневника
                  </p>
                  <NutrientLine values={recipePreview} />
                </div>
              ) : (
                <div className="mt-3">
                  <Alert tone="warning">Въведи брой порции, по-голям от 0.</Alert>
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "saved_meal" ? (
        <div className="mt-4 space-y-4">
          {savedMealsError ? (
            <Alert tone="danger">Запазените ястия не можаха да се заредят: {savedMealsError}</Alert>
          ) : null}
          {savedMealsLoading ? (
            <p className="text-sm text-ink/55">Зареждане на запазените ястия…</p>
          ) : null}
          {!savedMealsLoading && !savedMealsError && savedMeals.length === 0 ? (
            <EmptyState
              title="Няма запазени ястия"
              description="Все още няма запазени ястия. Щом създадеш ястие, то ще се появи тук за записване с един избор."
            />
          ) : null}
          {savedMeals.length > 0 ? (
            <ul className="space-y-2">
              {savedMeals.map((meal) => {
                const totals = savedMealTotals(itemsBySavedMeal.get(meal.id) ?? []);
                const isSelected = selectedSavedMealId === meal.id;
                const itemCount = itemsBySavedMeal.get(meal.id)?.length ?? 0;
                return (
                  <li key={meal.id}>
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setSelectedSavedMealId(meal.id);
                        setError(null);
                      }}
                      className={cn(
                        "w-full rounded-2xl border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
                        isSelected
                          ? "border-forest bg-forest/10"
                          : "border-ink/10 bg-white/60 hover:border-forest/30 hover:bg-white",
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="break-words font-semibold">{meal.name}</p>
                          <p className="mt-0.5 text-xs text-ink/50">
                            За 1 ястие · съставки: {itemCount}
                          </p>
                        </div>
                        <div className="text-left text-xs sm:text-right">
                          <p className="font-bold text-ink">
                            {formatNutrient(totals.kcal, 0)} kcal
                          </p>
                          <p className="mt-0.5 text-ink/55">
                            Б {formatAmount(totals.protein_g, 1, "г")} · В{" "}
                            {formatAmount(totals.carbs_g, 1, "г")} · М{" "}
                            {formatAmount(totals.fat_g, 1, "г")}
                          </p>
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}

          {selectedSavedMeal && selectedSavedMealTotals ? (
            <div className="rounded-2xl border border-forest/20 bg-forest/5 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{selectedSavedMeal.name}</p>
                  <p className="mt-0.5 text-xs text-ink/50">За 1 ястие</p>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSelectedSavedMealId(null);
                    setError(null);
                  }}
                >
                  Друг избор
                </Button>
              </div>
              <NutrientLine values={selectedSavedMealTotals} />
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Брой ястия" hint="Може дробно число, напр. 0,5.">
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={savedMealServingsInput}
                    onChange={(event) => setSavedMealServingsInput(event.target.value)}
                  />
                </Field>
              </div>
              {savedMealPreview ? (
                <div className="mt-3 rounded-2xl border border-ink/10 bg-white/60 p-3">
                  <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                    Запис в дневника
                  </p>
                  <NutrientLine values={savedMealPreview} />
                </div>
              ) : (
                <div className="mt-3">
                  <Alert tone="warning">Въведи брой ястия, по-голям от 0.</Alert>
                </div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="mt-4">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Затвори
        </Button>
        <Button onClick={() => void handleSubmit()} disabled={saving}>
          {saving ? "Записване…" : "Добави в дневника"}
        </Button>
      </div>
    </AppDialog>
  );
}
