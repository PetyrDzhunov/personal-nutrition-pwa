import { type KeyboardEvent, useRef, useState } from "react";
import { PageHeader } from "../../components/ui";
import type { FoodRow } from "../../db/models";
import { cn } from "../../lib/cn";
import { emptyOwnFoodDraft, ownFoodDraftFromFood } from "./foodsLogic";
import { type OwnFoodDialogRequest, OwnFoodsPanel } from "./OwnFoodsPanel";
import { RecipesPanel } from "./RecipesPanel";
import { SavedMealsPanel } from "./SavedMealsPanel";
import { SearchPanel } from "./SearchPanel";

const TABS = [
  { id: "search", label: "Търсене" },
  { id: "own", label: "Собствени храни" },
  { id: "recipes", label: "Рецепти" },
  { id: "meals", label: "Ястия" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export function FoodsPage() {
  const [activeTab, setActiveTab] = useState<TabId>("search");
  const [ownDialog, setOwnDialog] = useState<OwnFoodDialogRequest | null>(null);
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    search: null,
    own: null,
    recipes: null,
    meals: null,
  });

  function openOwnCreate(initialDraft = emptyOwnFoodDraft()) {
    setOwnDialog({ kind: "create", initialDraft });
    setActiveTab("own");
  }

  function openOwnCreateWithBarcode(barcode: string) {
    openOwnCreate({ ...emptyOwnFoodDraft(), barcode });
  }

  function openOwnCopy(food: FoodRow) {
    openOwnCreate(ownFoodDraftFromFood(food, []));
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = TABS.length - 1;
    }
    if (nextIndex == null) {
      return;
    }
    event.preventDefault();
    const nextTab = TABS[nextIndex];
    if (!nextTab) {
      return;
    }
    setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  }

  return (
    <div>
      <PageHeader
        eyebrow="Храни"
        title="От етикета до дневника"
        description="Търси в локалния каталог, сканирай баркод или създай свои храни, рецепти и ястия. Всичко остава на устройството."
      />

      <div
        role="tablist"
        aria-label="Раздели за храни"
        className="flex flex-wrap gap-2 rounded-[1.75rem] border border-ink/10 bg-paper/60 p-2"
      >
        {TABS.map((tab, index) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                tabRefs.current[tab.id] = element;
              }}
              type="button"
              role="tab"
              id={`foods-tab-${tab.id}`}
              aria-selected={active}
              aria-controls={`foods-panel-${tab.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "inline-flex min-h-11 items-center justify-center rounded-full px-4 py-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
                active ? "bg-ink text-paper" : "text-ink/65 hover:bg-ink/5 hover:text-ink",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`foods-panel-${activeTab}`}
        aria-labelledby={`foods-tab-${activeTab}`}
        className="mt-5"
      >
        {activeTab === "search" ? (
          <SearchPanel
            onCreateOwnFood={() => openOwnCreate()}
            onCreateWithBarcode={openOwnCreateWithBarcode}
            onCopyToOwn={openOwnCopy}
          />
        ) : null}
        {activeTab === "own" ? (
          <OwnFoodsPanel dialog={ownDialog} onDialogChange={setOwnDialog} />
        ) : null}
        {activeTab === "recipes" ? <RecipesPanel /> : null}
        {activeTab === "meals" ? <SavedMealsPanel /> : null}
      </div>
    </div>
  );
}
