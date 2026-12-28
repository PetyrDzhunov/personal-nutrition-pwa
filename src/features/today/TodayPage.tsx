import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  Droplets,
  Info,
  Plus,
  Settings,
  Utensils,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useRuntimeStore } from "../../app/runtime";
import { InfoDialog } from "../../components/InfoDialog";
import { Alert, Badge, Button, EmptyState, Panel, ProgressBar, Stat } from "../../components/ui";
import { dbExecute } from "../../db/client";
import { useDbData } from "../../db/hooks";
import type {
  DiaryEntryRow,
  GoalsRow,
  MealSlotRow,
  ProfileRow,
  WaterLogRow,
  WeightRow,
} from "../../db/models";
import { formatDisplayDate, formatLongDate, todayIso } from "../../lib/dates";
import { formatNutrient, sumNutrients } from "../../lib/nutrition";
import { OnboardingDialog } from "../settings/OnboardingDialog";

function entriesToNutrients(entries: DiaryEntryRow[]) {
  return sumNutrients(
    entries.map((entry) => ({
      kcal: entry.kcal,
      protein_g: entry.protein_g,
      carbs_g: entry.carbs_g,
      fat_g: entry.fat_g,
      fiber_g: entry.fiber_g,
      sugars_g: entry.sugars_g,
      sodium_mg: entry.sodium_mg,
    })),
  );
}

export function TodayPage() {
  const today = todayIso();
  const queryClient = useQueryClient();
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [waterError, setWaterError] = useState<string | null>(null);
  const seedState = useRuntimeStore((state) => state.seedState);
  const seedCount = useRuntimeStore((state) => state.seedCount);

  const { data: profileRows = [], isLoading: profileLoading } = useDbData<ProfileRow>(
    ["profile"],
    "SELECT * FROM profile WHERE id = 1",
  );
  const {
    data: goals = [],
    isLoading: goalsLoading,
    isError: goalsError,
  } = useDbData<GoalsRow>(
    ["goals", "active", today],
    "SELECT * FROM goals WHERE effective_from <= ? ORDER BY effective_from DESC LIMIT 1",
    [today],
  );
  const {
    data: entries = [],
    isLoading: entriesLoading,
    isError: entriesError,
  } = useDbData<DiaryEntryRow>(
    ["diary", "day", today],
    "SELECT * FROM diary_entries WHERE date = ? ORDER BY logged_at, id",
    [today],
  );
  const { data: slots = [] } = useDbData<MealSlotRow>(
    ["meal-slots"],
    "SELECT * FROM meal_slots ORDER BY sort_order, id",
  );
  const { data: waterRows = [] } = useDbData<WaterLogRow>(
    ["water", today],
    "SELECT * FROM water_logs WHERE date = ?",
    [today],
  );
  const { data: weightRows = [] } = useDbData<WeightRow>(
    ["weights", "latest"],
    "SELECT * FROM weights ORDER BY date DESC LIMIT 1",
  );
  const { data: foodCountRows = [] } = useDbData<{ count: number }>(
    ["foods", "count"],
    "SELECT COUNT(*) AS count FROM foods",
  );
  const { data: diaryCountRows = [] } = useDbData<{ count: number }>(
    ["diary", "count"],
    "SELECT COUNT(*) AS count FROM diary_entries",
  );
  const { data: backupRows = [] } = useDbData<{ value: string }>(
    ["settings", "last-backup"],
    "SELECT value FROM settings WHERE key = 'last_backup_at'",
  );

  const profile = profileRows[0];
  const goal = goals[0];
  const water = waterRows[0]?.amount_ml ?? 0;
  const latestWeight = weightRows[0];
  const totals = entriesToNutrients(entries);
  const foodCount = foodCountRows[0]?.count ?? seedCount;
  const diaryCount = diaryCountRows[0]?.count ?? 0;
  const lastBackup = backupRows[0]?.value ?? null;
  const backupOld = lastBackup
    ? Date.now() - new Date(lastBackup).getTime() > 7 * 24 * 60 * 60 * 1000
    : diaryCount > 0;
  const isLoading = profileLoading || goalsLoading || entriesLoading;
  const hasError = goalsError || entriesError;

  const addWater = async (amount: number) => {
    setWaterError(null);
    try {
      const now = new Date().toISOString();
      await dbExecute(
        `INSERT INTO water_logs (date, amount_ml, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (date) DO UPDATE SET amount_ml = MAX(0, water_logs.amount_ml + excluded.amount_ml), updated_at = excluded.updated_at`,
        [today, amount, now],
      );
      await queryClient.invalidateQueries({ queryKey: ["water", today] });
    } catch (error) {
      setWaterError(error instanceof Error ? error.message : "Водата не можа да се запише.");
    }
  };

  const completed = [
    Boolean(profile?.onboarding_complete) && Boolean(goal),
    foodCount > 0,
    diaryCount > 0,
    Boolean(lastBackup),
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]">
      <div className="min-w-0 space-y-6">
        <section className="relative overflow-hidden rounded-[2.25rem] bg-ink px-6 py-9 text-paper shadow-card sm:px-10 sm:py-12">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full border border-paper/10 bg-paper/5"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-28 -left-16 size-72 rounded-full border border-sun/20 bg-sun/10"
          />

          <div className="relative">
            <p className="text-xs font-semibold uppercase tracking-[0.26em] text-sun">
              {formatLongDate(new Date())}
            </p>
            <h1 className="mt-5 max-w-2xl font-display text-4xl leading-[1.04] sm:text-5xl lg:text-6xl">
              Яснота за <em className="text-sun">всеки ден</em>, без излишен шум.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-paper/75 sm:text-lg">
              {profile?.onboarding_complete
                ? `Днес е ${formatDisplayDate(today)}${profile.display_name ? `, ${profile.display_name}` : ""}. Ето какво е записано до момента.`
                : "Личен хранителен дневник, който живее на устройството ти. Без абонаменти, реклами и чужд сървър."}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              {profile?.onboarding_complete ? (
                <Link
                  to="/diary"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-sun px-5 py-3 text-sm font-bold text-ink transition hover:bg-[#f7d170] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper"
                >
                  Отвори дневника
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              ) : (
                <Button
                  variant="sun"
                  onClick={() => setOnboardingOpen(true)}
                  disabled={profileLoading}
                  className="px-5 py-3 focus-visible:outline-paper"
                >
                  Настрой профила и целите
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
              )}
              <InfoDialog>
                <Info className="size-4" aria-hidden="true" />
                За приложението
              </InfoDialog>
            </div>

            <dl className="mt-10 grid max-w-lg grid-cols-3 gap-3 text-sm sm:gap-4">
              <div className="rounded-2xl border border-paper/12 bg-paper/6 p-3">
                <dt className="text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-paper/55">
                  Цена
                </dt>
                <dd className="mt-1 font-display text-xl font-semibold sm:text-2xl">0 лв.</dd>
              </div>
              <div className="rounded-2xl border border-paper/12 bg-paper/6 p-3">
                <dt className="text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-paper/55">
                  Данни
                </dt>
                <dd className="mt-1 font-display text-xl font-semibold sm:text-2xl">Твои</dd>
              </div>
              <div className="rounded-2xl border border-paper/12 bg-paper/6 p-3">
                <dt className="text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-paper/55">
                  Работа
                </dt>
                <dd className="mt-1 font-display text-xl font-semibold sm:text-2xl">Офлайн</dd>
              </div>
            </dl>
          </div>
        </section>

        {hasError ? (
          <Alert tone="danger">
            Част от данните за днес не можаха да се заредят. Опитай да презаредиш приложението; ако
            проблемът остане, провери дали хранилището на браузъра е достъпно.
          </Alert>
        ) : null}

        {isLoading ? (
          <Panel>
            <p className="text-sm text-ink/55">Зареждам днешните данни…</p>
          </Panel>
        ) : (
          <>
            <Panel>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">Днес</p>
                  <h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">
                    Дневен баланс
                  </h2>
                </div>
                {goal ? (
                  <Badge tone="forest">Цел: {formatNutrient(goal.calories)} kcal</Badge>
                ) : (
                  <Badge tone="sun">Няма зададена цел</Badge>
                )}
              </div>

              {!goal ? (
                <div className="mt-5">
                  <Alert tone="info">
                    Задай профил и калорийна цел, за да виждаш остатъка за деня.{" "}
                    <Link to="/settings" className="font-bold underline underline-offset-2">
                      Към настройките
                    </Link>
                  </Alert>
                </div>
              ) : (
                <>
                  <div className="mt-5 grid gap-3 sm:grid-cols-3">
                    <Stat
                      label="Прието"
                      value={formatNutrient(totals.kcal)}
                      unit="kcal"
                      hint={
                        entries.length === 0 ? "Няма записи за днес" : `${entries.length} записа`
                      }
                      accent
                    />
                    <Stat
                      label="Цел"
                      value={formatNutrient(goal.calories)}
                      unit="kcal"
                      hint="Активна цел за днес"
                    />
                    <Stat
                      label={totals.kcal > goal.calories ? "Над целта" : "Остават"}
                      value={formatNutrient(Math.abs(goal.calories - totals.kcal))}
                      unit="kcal"
                      hint={`${formatNutrient(goal.protein_g)} г протеин · ${formatNutrient(goal.carbs_g)} г въглехидрати · ${formatNutrient(goal.fat_g)} г мазнини`}
                    />
                  </div>
                  <div className="mt-5 space-y-4">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-ink/60">
                        <span>Калории</span>
                        <span>
                          {formatNutrient(totals.kcal)} / {formatNutrient(goal.calories)} kcal
                        </span>
                      </div>
                      <ProgressBar value={totals.kcal} max={goal.calories} />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-3">
                      {[
                        {
                          label: "Протеин",
                          value: totals.protein_g,
                          max: goal.protein_g,
                          unit: "г",
                        },
                        {
                          label: "Въглехидрати",
                          value: totals.carbs_g,
                          max: goal.carbs_g,
                          unit: "г",
                        },
                        { label: "Мазнини", value: totals.fat_g, max: goal.fat_g, unit: "г" },
                      ].map((macro) => (
                        <div key={macro.label}>
                          <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-ink/60">
                            <span>{macro.label}</span>
                            <span>
                              {formatNutrient(macro.value)} / {formatNutrient(macro.max)}{" "}
                              {macro.unit}
                            </span>
                          </div>
                          <ProgressBar value={macro.value} max={macro.max} />
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
              <div className="mt-5 flex flex-wrap gap-2">
                <Link
                  to="/diary"
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-bold text-paper transition hover:bg-forest"
                >
                  <Utensils className="size-4" aria-hidden="true" />
                  Дневник и хранения
                </Link>
              </div>
            </Panel>

            <Panel>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">
                    Хранения
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-semibold">Днес в дневника</h2>
                </div>
                <Link
                  to="/diary"
                  className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-bold text-forest hover:bg-ink/5"
                >
                  Всички
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </div>
              {entries.length === 0 ? (
                <div className="mt-5">
                  <EmptyState
                    title="Днес още няма записи"
                    description="Добави храна от каталога, собствена рецепта или бърз запис с калории и макроси."
                  >
                    <Link
                      to="/diary"
                      className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-bold text-paper hover:bg-forest"
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      Добави в дневника
                    </Link>
                  </EmptyState>
                </div>
              ) : (
                <ul className="mt-4 divide-y divide-ink/8">
                  {slots.map((slot) => {
                    const slotEntries = entries.filter((entry) => entry.meal_id === slot.id);
                    if (slotEntries.length === 0) {
                      return null;
                    }
                    const slotTotals = entriesToNutrients(slotEntries);
                    return (
                      <li key={slot.id} className="py-4 first:pt-0 last:pb-0">
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-sm font-bold">{slot.name}</p>
                          <span className="text-sm font-semibold text-ink/60">
                            {formatNutrient(slotTotals.kcal)} kcal
                          </span>
                        </div>
                        <ul className="mt-1.5 space-y-1 text-sm text-ink/65">
                          {slotEntries.slice(0, 4).map((entry) => (
                            <li key={entry.id} className="flex justify-between gap-3">
                              <span className="min-w-0 truncate">{entry.label}</span>
                              <span className="shrink-0">{formatNutrient(entry.kcal)} kcal</span>
                            </li>
                          ))}
                          {slotEntries.length > 4 ? (
                            <li className="text-xs text-ink/40">и още {slotEntries.length - 4}…</li>
                          ) : null}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          </>
        )}
      </div>

      <aside className="min-w-0 space-y-6">
        {backupOld ? (
          <Alert tone="warning">
            {lastBackup
              ? "Последното резервно копие е от преди повече от 7 дни. Изтегли свеж JSON backup, за да не зависиш от браузъра."
              : "Още няма резервно копие. Данните са само на това устройство — изтегли JSON backup от Настройки."}{" "}
            <Link to="/settings" className="font-bold underline underline-offset-2">
              Към backup
            </Link>
          </Alert>
        ) : null}

        {profile?.onboarding_complete ? (
          <Panel>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">Бързо</p>
            <h2 className="mt-1 font-display text-2xl font-semibold">Вода и тегло</h2>
            <div className="mt-4 rounded-2xl bg-canvas p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-sm font-bold">
                  <Droplets className="size-4 text-forest" aria-hidden="true" />
                  Вода
                </span>
                <span className="text-sm font-semibold text-ink/65">
                  {formatNutrient(water)} / {formatNutrient(profile.water_goal_ml ?? 2000)} мл
                </span>
              </div>
              <div className="mt-3">
                <ProgressBar value={water} max={profile.water_goal_ml ?? 2000} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => void addWater(250)}>
                  +250 мл
                </Button>
                <Button variant="secondary" onClick={() => void addWater(500)}>
                  +500 мл
                </Button>
              </div>
              {waterError ? (
                <p className="mt-2 text-xs font-semibold text-coral">{waterError}</p>
              ) : null}
            </div>

            <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-canvas p-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-ink/45">
                  Последно тегло
                </p>
                <p className="mt-1 font-display text-2xl font-semibold">
                  {latestWeight ? `${formatNutrient(latestWeight.weight_kg, 1)} кг` : "—"}
                </p>
                {latestWeight ? (
                  <p className="text-xs text-ink/45">{formatDisplayDate(latestWeight.date)}</p>
                ) : null}
              </div>
              <Link
                to="/progress"
                className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-bold text-forest hover:bg-ink/5"
              >
                Напредък
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          </Panel>
        ) : null}

        <Panel>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">Първи стъпки</p>
          <h2 className="mt-1 font-display text-2xl font-semibold">Всичко на едно място</h2>
          <p className="mt-2 text-sm leading-6 text-ink/55">
            Личен дневник, собствени храни и рецепти, седмичен план и списък за пазаруване — без
            акаунт и без облак.
          </p>

          <ul className="mt-5 space-y-3">
            {[
              {
                title: "Профил и цели",
                done: completed[0],
                to: "/settings",
                hint: "Изчисли калории и макроси по Mifflin–St Jeor.",
              },
              {
                title: "Хранителна база",
                done: completed[1],
                to: "/foods",
                hint:
                  foodCount > 0
                    ? `${foodCount.toLocaleString("bg-BG")} записа в локалния индекс`
                    : seedState === "loading"
                      ? "Зарежда се…"
                      : "Каталогът още не е наличен — създай собствена храна.",
              },
              {
                title: "Първи запис в дневника",
                done: completed[2],
                to: "/diary",
                hint: "Храна, рецепта, ястие или бързо добавяне.",
              },
              {
                title: "Резервно копие",
                done: completed[3],
                to: "/settings",
                hint: lastBackup
                  ? `Последно: ${formatDisplayDate(lastBackup.slice(0, 10))}`
                  : "JSON backup пази дневника при смяна на устройство.",
              },
            ].map((item) => (
              <li key={item.title}>
                <Link
                  to={item.to}
                  className="flex items-start gap-3 rounded-2xl p-2 transition hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-coral"
                >
                  {item.done ? (
                    <CheckCircle2
                      className="mt-0.5 size-5 shrink-0 text-forest"
                      aria-label="Готово"
                    />
                  ) : (
                    <Circle className="mt-0.5 size-5 shrink-0 text-ink/25" aria-label="Предстои" />
                  )}
                  <span className="min-w-0">
                    <span className="block text-sm font-bold">{item.title}</span>
                    <span className="mt-0.5 block text-xs leading-5 text-ink/50">{item.hint}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          <Link
            to="/settings"
            className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full border border-ink/15 px-4 py-2 text-sm font-bold text-ink transition hover:bg-canvas"
          >
            <Settings className="size-4" aria-hidden="true" />
            Настройки и данни
          </Link>
        </Panel>

        <div className="px-1 text-xs leading-5 text-ink/40">
          Хранителните стойности са ориентировъчни и не заменят медицински съвет. Лицензите и
          източниците са описани в Настройки → Източници.
        </div>
      </aside>
      {!profileLoading ? (
        <OnboardingDialog open={onboardingOpen} onOpenChange={setOnboardingOpen} />
      ) : null}
    </div>
  );
}
