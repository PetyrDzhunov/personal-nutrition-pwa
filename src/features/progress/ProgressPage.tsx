import { type KeyboardEvent, useRef, useState } from "react";
import { PageHeader } from "../../components/ui";
import { useDbData } from "../../db/hooks";
import type { ProfileRow } from "../../db/models";
import { cn } from "../../lib/cn";
import { todayIso } from "../../lib/dates";
import { ChartsTab } from "./ChartsTab";
import { MeasurementsTab } from "./MeasurementsTab";
import { ProgressError, ProgressLoading } from "./ProgressStates";
import { PROFILE_SQL, progressKeys } from "./queries";
import type { ChartPeriod } from "./series";
import { WaterTab } from "./WaterTab";
import { WeightTab } from "./WeightTab";

const TABS = [
  { key: "weight", label: "Тегло" },
  { key: "measurements", label: "Мерки" },
  { key: "water", label: "Вода" },
  { key: "charts", label: "Графики" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

export function ProgressPage() {
  const profileQuery = useDbData<ProfileRow>(progressKeys.profile, PROFILE_SQL);
  const [activeTab, setActiveTab] = useState<TabKey>("weight");
  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>("7");
  const [chartEndDate, setChartEndDate] = useState(todayIso());
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const profile = profileQuery.data?.[0] ?? null;

  function focusTab(index: number) {
    const bounded = (index + TABS.length) % TABS.length;
    const tab = TABS[bounded];
    if (!tab) {
      return;
    }
    setActiveTab(tab.key);
    tabRefs.current[bounded]?.focus();
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        event.preventDefault();
        focusTab(index + 1);
        break;
      case "ArrowLeft":
      case "ArrowUp":
        event.preventDefault();
        focusTab(index - 1);
        break;
      case "Home":
        event.preventDefault();
        focusTab(0);
        break;
      case "End":
        event.preventDefault();
        focusTab(TABS.length - 1);
        break;
      default:
        break;
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Напредък"
        title="Промените, които се виждат във времето"
        description="Тегло, телесни мерки, вода и графики. Празните дни се показват като „няма запис“, а не като нула."
      />

      <div
        role="tablist"
        aria-label="Раздели за напредък"
        aria-orientation="horizontal"
        className="grid grid-cols-2 gap-1 rounded-[1.75rem] border border-ink/10 bg-paper/70 p-2 sm:grid-cols-4"
      >
        {TABS.map((tab, index) => {
          const selected = tab.key === activeTab;
          return (
            <button
              key={tab.key}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`progress-tab-${tab.key}`}
              aria-selected={selected}
              aria-controls={`progress-panel-${tab.key}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveTab(tab.key)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "inline-flex min-h-11 items-center justify-center rounded-full px-3 py-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
                selected
                  ? "bg-ink text-paper shadow-sm"
                  : "text-ink/70 hover:bg-ink/5 hover:text-ink",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        id={`progress-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`progress-tab-${activeTab}`}
        className="min-w-0"
      >
        {profileQuery.isPending ? (
          <ProgressLoading label="Зареждане на профила…" />
        ) : profileQuery.isError ? (
          <ProgressError
            title="Данните не можаха да се заредят"
            onRetry={() => {
              void profileQuery.refetch();
            }}
          />
        ) : activeTab === "weight" ? (
          <WeightTab profile={profile} />
        ) : activeTab === "measurements" ? (
          <MeasurementsTab />
        ) : activeTab === "water" ? (
          <WaterTab profile={profile} />
        ) : (
          <ChartsTab
            profile={profile}
            period={chartPeriod}
            onPeriodChange={setChartPeriod}
            endDate={chartEndDate}
            onEndDateChange={setChartEndDate}
          />
        )}
      </div>
    </div>
  );
}
