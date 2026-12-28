import { Lightbulb, Plus } from "lucide-react";
import { useMemo } from "react";
import { Alert, Badge, Button, Panel } from "../../components/ui";
import { formatDisplayDate } from "../../lib/dates";
import { formatNutrient } from "../../lib/nutrition";
import type { RemainingBudget } from "./calculations";
import { type DaySuggestion, type SuggestionRecipe, suggestRecipesForDay } from "./suggestions";

export function SuggestionsPanel({
  date,
  remaining,
  recipes,
  usedRecipeIds,
  onAdd,
}: {
  date: string;
  remaining: RemainingBudget | null;
  recipes: readonly SuggestionRecipe[];
  usedRecipeIds: readonly number[];
  onAdd: (suggestion: DaySuggestion) => void;
}) {
  const result = useMemo(() => {
    if (!remaining) {
      return null;
    }
    return suggestRecipesForDay({
      recipes,
      remaining: {
        kcal: remaining.kcal,
        protein_g: remaining.protein_g,
        carbs_g: remaining.carbs_g,
        fat_g: remaining.fat_g,
      },
      usedRecipeIds,
    });
  }, [remaining, recipes, usedRecipeIds]);

  return (
    <Panel className="mb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">
            Помощник за попълване
          </p>
          <h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">
            Идеи за {formatDisplayDate(date)}
          </h2>
        </div>
        <Badge tone="sun">Без AI · само сметки</Badge>
      </div>
      <p className="mt-2 text-sm leading-6 text-ink/55">
        Предложенията идват от личните ти рецепти и се съобразяват с оставащите калории и макроси за
        избрания ден. Рецептите, които вече са в плана за деня, не се повтарят.
      </p>

      {!remaining ? (
        <div className="mt-4">
          <Alert tone="info">
            Няма активна цел за {formatDisplayDate(date)}. Задай цел в профила, за да изчислим
            остатъка и да предложим рецепти.
          </Alert>
        </div>
      ) : (
        <div className="mt-4">
          <div className="rounded-2xl border border-ink/10 bg-white/50 p-4">
            <p className="flex flex-wrap items-center gap-2 font-display text-2xl font-semibold">
              {remaining.kcal > 0 ? (
                <>Остават {formatNutrient(remaining.kcal, 0)} kcal</>
              ) : remaining.kcal < 0 ? (
                <>Над целта с {formatNutrient(Math.abs(remaining.kcal), 0)} kcal</>
              ) : (
                <>Остават 0 kcal</>
              )}
            </p>
            <p className="mt-1 text-xs leading-5 text-ink/50">
              Остават още: {formatNutrient(Math.max(0, remaining.protein_g), 0)} г протеин ·{" "}
              {formatNutrient(Math.max(0, remaining.carbs_g), 0)} г въглехидрати ·{" "}
              {formatNutrient(Math.max(0, remaining.fat_g), 0)} г мазнини
            </p>
          </div>

          {result && result.suggestions.length > 0 ? (
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {result.suggestions.map((suggestion) => (
                <li
                  key={suggestion.recipeId}
                  className="flex flex-col gap-2 rounded-2xl border border-ink/10 bg-white/50 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="break-words text-sm font-bold">{suggestion.name}</p>
                    <p className="mt-1 text-xs leading-5 text-ink/55">
                      {formatNutrient(suggestion.kcal, 0)} kcal · Б{" "}
                      {formatNutrient(suggestion.protein_g, 1)} г · В{" "}
                      {formatNutrient(suggestion.carbs_g, 1)} г · М{" "}
                      {formatNutrient(suggestion.fat_g, 1)} г
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    className="shrink-0"
                    aria-label={`Добави ${suggestion.name}`}
                    onClick={() => onAdd(suggestion)}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    Добави
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-3">
              <Alert tone="info">
                <span className="flex items-start gap-2">
                  <Lightbulb className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{result?.message ?? "Няма достатъчно подходящи рецепти за този ден."}</span>
                </span>
              </Alert>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}
