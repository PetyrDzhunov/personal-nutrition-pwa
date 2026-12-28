import { useQuery } from "@tanstack/react-query";
import { Barcode, Camera, ChevronRight, LoaderCircle, Plus, Search } from "lucide-react";
import { useState } from "react";
import { Alert, Badge, Button, EmptyState, Field, Input, Panel, Select } from "../../components/ui";
import { dbQuery } from "../../db/client";
import type { FoodRow } from "../../db/models";
import { findFoodByBarcode, searchFoods } from "../../lib/foodSearch";
import { BarcodeScannerDialog } from "./BarcodeScannerDialog";
import { FoodDetailDialog } from "./FoodDetailDialog";
import {
  errorMessage,
  FOOD_SOURCE_LABEL,
  FOOD_SOURCE_TONE,
  formatSourceDate,
  hasIncompleteNutrition,
  normalizeBarcode,
  nutritionViewFromFood,
} from "./foodsLogic";
import { NutritionLine } from "./NutritionDisplay";
import { useDebouncedValue } from "./useDebouncedValue";

type SourceFilter = "all" | "usda" | "off" | "user";

type BarcodeLookup =
  | { status: "idle" }
  | { status: "loading"; barcode: string }
  | { status: "not-found"; barcode: string }
  | { status: "found"; barcode: string; food: FoodRow }
  | { status: "error"; message: string };

function FoodResultCard({ food, onSelect }: { food: FoodRow; onSelect: (food: FoodRow) => void }) {
  return (
    <li>
      <article className="rounded-3xl border border-ink/10 bg-white/60 p-4 transition hover:border-forest/40 hover:bg-white">
        <button
          type="button"
          onClick={() => onSelect(food)}
          className="flex min-h-11 w-full flex-wrap items-start justify-between gap-2 rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
        >
          <span className="min-w-0">
            <span className="block break-words font-semibold">{food.name}</span>
            {food.brand ? (
              <span className="mt-0.5 block text-sm text-ink/60">{food.brand}</span>
            ) : null}
          </span>
          <span className="flex flex-wrap items-center gap-1.5">
            <Badge tone={FOOD_SOURCE_TONE[food.source]}>{FOOD_SOURCE_LABEL[food.source]}</Badge>
            {hasIncompleteNutrition(food) ? <Badge tone="coral">непълен запис</Badge> : null}
          </span>
        </button>
        <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink/55">
          {food.barcode ? <span>Баркод: {food.barcode}</span> : <span>Без баркод</span>}
          <span>Последна промяна: {formatSourceDate(food.source_updated_at)}</span>
        </p>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
          <span className="text-xs font-semibold text-ink/45">За 100 г:</span>
          <NutritionLine values={nutritionViewFromFood(food)} />
        </div>
        <p
          aria-hidden="true"
          className="mt-2 flex items-center gap-1 text-xs font-bold text-forest"
        >
          Отвори детайли
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </p>
      </article>
    </li>
  );
}

export function SearchPanel({
  onCreateOwnFood,
  onCreateWithBarcode,
  onCopyToOwn,
}: {
  onCreateOwnFood: () => void;
  onCreateWithBarcode: (barcode: string) => void;
  onCopyToOwn: (food: FoodRow) => void;
}) {
  const [term, setTerm] = useState("");
  const [source, setSource] = useState<SourceFilter>("all");
  const [selectedFood, setSelectedFood] = useState<FoodRow | null>(null);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [lookup, setLookup] = useState<BarcodeLookup>({ status: "idle" });
  const [scannerOpen, setScannerOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const debouncedTerm = useDebouncedValue(term, 250);

  const catalogCountQuery = useQuery({
    queryKey: ["foods", "catalog-count"],
    queryFn: () =>
      dbQuery<{ count: number }>(
        "SELECT COUNT(*) AS count FROM foods WHERE source IN ('usda', 'off')",
      ),
    refetchInterval: (query) => (Number(query.state.data?.[0]?.count ?? 0) === 0 ? 2000 : false),
  });
  const catalogCount = Number(catalogCountQuery.data?.[0]?.count ?? 0);

  const resultsQuery = useQuery({
    queryKey: ["foods", "search", debouncedTerm, source, catalogCount],
    queryFn: () => searchFoods(debouncedTerm, { source, limit: 40 }),
    placeholderData: (previous) => previous,
  });
  const results = resultsQuery.data ?? [];

  async function lookupBarcode(raw: string) {
    const normalized = normalizeBarcode(raw);
    if (normalized === "") {
      setLookup({ status: "error", message: "Въведи баркод за търсене." });
      return;
    }
    setBarcodeInput(normalized);
    setNotice(null);
    setLookup({ status: "loading", barcode: normalized });
    try {
      const food = await findFoodByBarcode(normalized);
      if (food) {
        setLookup({ status: "found", barcode: normalized, food });
        setSelectedFood(food);
      } else {
        setLookup({ status: "not-found", barcode: normalized });
      }
    } catch (cause) {
      setLookup({
        status: "error",
        message: `Търсенето на баркода не успя. ${errorMessage(cause)}`,
      });
    }
  }

  const resultsCountText =
    results.length === 0 ? "Няма намерени храни" : `Намерени храни: ${results.length}`;

  return (
    <div className="space-y-5">
      {notice ? <Alert tone="info">{notice}</Alert> : null}

      <Panel>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-2xl font-semibold">Търсене в локалния каталог</h2>
          <span className="text-xs text-ink/45">Работи офлайн</span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_13rem]">
          <Field label="Търсене" hint="По име, марка, баркод или алтернативно име.">
            <Input
              type="search"
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Например „кисело мляко“ или 3800123456789"
            />
          </Field>
          <Field label="Източник">
            <Select
              value={source}
              onChange={(event) => setSource(event.target.value as SourceFilter)}
            >
              <option value="all">Всички</option>
              <option value="usda">USDA</option>
              <option value="off">Open Food Facts</option>
              <option value="user">Собствени</option>
            </Select>
          </Field>
        </div>

        <div className="mt-5 rounded-2xl border border-ink/10 bg-canvas/60 p-4">
          <h3 className="flex items-center gap-2 font-display text-xl font-semibold">
            <Barcode className="size-5" aria-hidden="true" />
            Баркод
          </h3>
          <p className="mt-1 text-sm leading-6 text-ink/55">
            Въведи баркод ръчно или го сканирай с камера. Търсенето е само в локалния индекс.
          </p>
          <div className="mt-3 flex flex-col gap-2 lg:flex-row lg:items-end">
            <Field label="Ръчен баркод" className="min-w-0 flex-1">
              <Input
                value={barcodeInput}
                onChange={(event) => {
                  setBarcodeInput(event.target.value);
                  if (lookup.status !== "idle") {
                    setLookup({ status: "idle" });
                  }
                }}
                inputMode="numeric"
                placeholder="Например 3800123456789"
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void lookupBarcode(barcodeInput);
                  }
                }}
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => void lookupBarcode(barcodeInput)}
                disabled={lookup.status === "loading"}
              >
                {lookup.status === "loading" ? (
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="size-4" aria-hidden="true" />
                )}
                Намери
              </Button>
              <Button variant="secondary" onClick={() => setScannerOpen(true)}>
                <Camera className="size-4" aria-hidden="true" />
                Сканирай с камера
              </Button>
            </div>
          </div>
          <div className="mt-3 space-y-2">
            {lookup.status === "loading" ? (
              <Alert tone="info">
                <span className="inline-flex items-center gap-2">
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                  Търся баркод {lookup.barcode} в локалния индекс…
                </span>
              </Alert>
            ) : null}
            {lookup.status === "not-found" ? (
              <Alert tone="warning">
                <p>
                  Няма намерен продукт с баркод{" "}
                  <span className="font-semibold">{lookup.barcode}</span> в локалния каталог.
                  Баркодът е само идентификатор — създай храна с този баркод и въведи стойностите от
                  етикета.
                </p>
                <div className="mt-3">
                  <Button onClick={() => onCreateWithBarcode(lookup.barcode)}>
                    <Plus className="size-4" aria-hidden="true" />
                    Създай храна с този баркод
                  </Button>
                </div>
              </Alert>
            ) : null}
            {lookup.status === "error" ? <Alert tone="danger">{lookup.message}</Alert> : null}
            {lookup.status === "found" ? (
              <Alert tone="info">
                <p>
                  Намерена храна:{" "}
                  <span className="font-semibold">
                    {lookup.food.name}
                    {lookup.food.brand ? ` (${lookup.food.brand})` : ""}
                  </span>
                  .
                  {hasIncompleteNutrition(lookup.food)
                    ? " Записът е непълен — можеш да го допълниш със собствена храна с този баркод."
                    : ""}
                </p>
                <div className="mt-3">
                  <Button variant="secondary" onClick={() => setSelectedFood(lookup.food)}>
                    Отвори детайли
                  </Button>
                </div>
              </Alert>
            ) : null}
          </div>
        </div>

        {catalogCountQuery.isSuccess && catalogCount === 0 ? (
          <div className="mt-4">
            <Alert tone="info">
              Вграденият каталог още се зарежда или липсва в тази инсталация. Собствените храни
              работят — можеш да създадеш своя храна, рецепта или ястие от съответния раздел.
            </Alert>
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-ink/70" aria-live="polite">
            {resultsQuery.isLoading && results.length === 0 ? "Търся…" : resultsCountText}
          </p>
          {results.length >= 40 ? (
            <span className="text-xs text-ink/45">
              Показани са първите 40 — уточни търсенето за повече.
            </span>
          ) : null}
        </div>

        {resultsQuery.isError ? (
          <div className="mt-3 space-y-2">
            <Alert tone="danger">Търсенето не успя. {errorMessage(resultsQuery.error)}</Alert>
            <Button variant="secondary" onClick={() => void resultsQuery.refetch()}>
              Опитай отново
            </Button>
          </div>
        ) : resultsQuery.isLoading && results.length === 0 ? (
          <div className="mt-3">
            <Alert tone="info">
              <span className="inline-flex items-center gap-2">
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                Търся в локалния каталог…
              </span>
            </Alert>
          </div>
        ) : results.length === 0 ? (
          <div className="mt-3">
            <EmptyState
              title="Няма намерени храни"
              description={
                source === "user"
                  ? "Още няма собствени храни с търсенето. Създай своя храна от етикета — после ще я намираш и тук."
                  : debouncedTerm.trim() === ""
                    ? "В локалния каталог няма храни за този филтър. Собствените храни работят и без вграден каталог."
                    : "Опитай с друг термин, провери правописа или създай собствена храна."
              }
            >
              <Button variant="secondary" onClick={onCreateOwnFood}>
                <Plus className="size-4" aria-hidden="true" />
                Нова собствена храна
              </Button>
            </EmptyState>
          </div>
        ) : (
          <ul className="mt-3 space-y-3">
            {results.map((food) => (
              <FoodResultCard key={food.id} food={food} onSelect={setSelectedFood} />
            ))}
          </ul>
        )}
      </Panel>

      {selectedFood ? (
        <FoodDetailDialog
          key={selectedFood.id}
          food={selectedFood}
          onClose={() => setSelectedFood(null)}
          onAdded={(message) => setNotice(message)}
          onCopyToOwn={onCopyToOwn}
        />
      ) : null}
      {scannerOpen ? (
        <BarcodeScannerDialog
          onClose={() => setScannerOpen(false)}
          onDetected={(code) => {
            setScannerOpen(false);
            void lookupBarcode(code);
          }}
        />
      ) : null}
    </div>
  );
}
