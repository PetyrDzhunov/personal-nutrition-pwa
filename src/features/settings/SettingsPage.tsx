import { ChevronRight } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { Alert, Button, PageHeader, Panel } from "../../components/ui";
import { useDbData } from "../../db/hooks";
import { formatBackupTimestamp, shouldRemindBackup } from "../../lib/backup";
import { BackupSection } from "./BackupSection";
import { GoalsHistory } from "./GoalsHistory";
import { MealSlotsSection } from "./MealSlotsSection";
import { ProfileForm } from "./ProfileForm";
import { SourcesSection } from "./SourcesSection";
import { useProfileBundle } from "./useProfileBundle";

const SETTINGS_TABS = [
  { id: "profile", label: "Профил и цели" },
  { id: "meals", label: "Хранения" },
  { id: "sources", label: "Източници" },
  { id: "backup", label: "Резервно копие" },
] as const;

type SettingsTabId = (typeof SETTINGS_TABS)[number]["id"];

export function SettingsPage() {
  const [activeTab, setActiveTab] = useState<SettingsTabId>("profile");
  const bundle = useProfileBundle();
  const { data: backupRows = [] } = useDbData<{ value: string }>(
    ["settings", "last-backup"],
    "SELECT value FROM settings WHERE key = 'last_backup_at'",
  );
  const lastBackupAt = backupRows[0]?.value ?? null;
  const backupReminder = shouldRemindBackup(lastBackupAt);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (
      event.key !== "ArrowRight" &&
      event.key !== "ArrowLeft" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    let nextIndex = index;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % SETTINGS_TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = SETTINGS_TABS.length - 1;
    }
    const nextTab = SETTINGS_TABS[nextIndex];
    if (!nextTab) {
      return;
    }
    setActiveTab(nextTab.id);
    document.getElementById(`settings-tab-${nextTab.id}`)?.focus();
  };

  return (
    <div>
      <PageHeader
        eyebrow="Настройки"
        title="Настройки и твоите данни"
        description="Профил и цели, хранения, източници и резервно копие. Всичко остава на това устройство."
      />

      {backupReminder ? (
        <div className="mb-5">
          <Alert tone="warning">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span>
                {lastBackupAt
                  ? `Последното резервно копие е от ${formatBackupTimestamp(lastBackupAt)} — преди повече от 7 дни. Изтегли свежо копие.`
                  : "Още няма резервно копие. Данните са само в този браузър — изтегли JSON backup."}
              </span>
              <Button
                variant="secondary"
                className="shrink-0"
                onClick={() => setActiveTab("backup")}
              >
                Към резервното копие
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </Alert>
        </div>
      ) : null}

      <div
        role="tablist"
        aria-label="Раздели на настройките"
        className="flex flex-wrap gap-2 rounded-[2rem] border border-ink/10 bg-paper/70 p-2 backdrop-blur-sm"
      >
        {SETTINGS_TABS.map((tab, index) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`settings-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`settings-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={[
                "inline-flex min-h-11 flex-1 basis-40 items-center justify-center rounded-full px-4 py-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral sm:basis-auto",
                selected
                  ? "bg-ink text-paper shadow-sm"
                  : "border border-ink/10 bg-white/50 text-ink/70 hover:bg-ink/5 hover:text-ink",
              ].join(" ")}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`settings-panel-${activeTab}`}
        aria-labelledby={`settings-tab-${activeTab}`}
        className="mt-6 space-y-6"
      >
        {activeTab === "profile" ? (
          <>
            {bundle.isLoading ? (
              <Panel>
                <p className="text-sm text-ink/55">Зареждам профила и целите…</p>
              </Panel>
            ) : bundle.isError ? (
              <Panel>
                <div className="space-y-3">
                  <Alert tone="danger">
                    Профилът и целите не можаха да се заредят. Провери дали хранилището на браузъра
                    е достъпно и опитай отново.
                  </Alert>
                  <Button variant="secondary" onClick={() => void bundle.refetch()}>
                    Опитай отново
                  </Button>
                </div>
              </Panel>
            ) : (
              <Panel>
                <div className="mb-5">
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">
                    Профил и цели
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">
                    Твоите числа
                  </h2>
                  <p className="mt-2 max-w-3xl text-sm leading-6 text-ink/55">
                    Изчисленията са по Mifflin–St Jeor с коефициент на активност. Всяко запазване
                    обновява профила, теглото за днес и днешната цел; миналите цели остават в
                    историята.
                  </p>
                </div>
                <ProfileForm
                  mode="settings"
                  profile={bundle.profile}
                  activeGoal={bundle.activeGoal}
                  latestWeight={bundle.latestWeight}
                  earliestWeight={bundle.earliestWeight}
                />
              </Panel>
            )}
            <GoalsHistory />
          </>
        ) : null}

        {activeTab === "meals" ? <MealSlotsSection /> : null}
        {activeTab === "sources" ? <SourcesSection /> : null}
        {activeTab === "backup" ? <BackupSection /> : null}
      </div>
    </div>
  );
}
