import { useQuery } from "@tanstack/react-query";
import { ExternalLink as ExternalLinkIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, Badge, Panel } from "../../components/ui";
import { initializeDatabase } from "../../db/client";
import { useDbData } from "../../db/hooks";
import { APP_VERSION, formatBackupTimestamp } from "../../lib/backup";
import { formatNutrient } from "../../lib/nutrition";

type SeedMeta = {
  version?: unknown;
  generated_at?: unknown;
  imported_at?: unknown;
  sources?: unknown;
};

function parseSeedMeta(raw: string | undefined): SeedMeta | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as SeedMeta;
    }
    return null;
  } catch {
    return null;
  }
}

function metaText(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center gap-1 font-semibold text-forest underline decoration-forest/30 underline-offset-4 transition hover:decoration-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
    >
      {children}
      <ExternalLinkIcon className="size-3.5 shrink-0" aria-hidden="true" />
    </a>
  );
}

const FOOD_SOURCES = [
  { key: "usda", label: "USDA FoodData Central" },
  { key: "off", label: "Open Food Facts" },
  { key: "user", label: "Собствени храни" },
] as const;

export function SourcesSection() {
  const { data: seedSettings = [] } = useDbData<{ key: string; value: string }>(
    ["settings", "food-seed"],
    "SELECT key, value FROM settings WHERE key IN ('food_seed_version', 'food_seed_food_count', 'food_seed_meta')",
  );
  const { data: foodCounts = [] } = useDbData<{ source: string; count: number }>(
    ["foods", "counts-by-source"],
    "SELECT source, COUNT(*) AS count FROM foods GROUP BY source",
  );
  const dbInfoQuery = useQuery({
    queryKey: ["db-info"],
    queryFn: () => initializeDatabase(),
    staleTime: Number.POSITIVE_INFINITY,
  });

  const metaRaw = seedSettings.find((row) => row.key === "food_seed_meta")?.value;
  const meta = parseSeedMeta(metaRaw);
  const seedVersion =
    seedSettings.find((row) => row.key === "food_seed_version")?.value ??
    metaText(meta?.version) ??
    null;
  const lastLoaded = metaText(meta?.imported_at);
  const generatedAt = metaText(meta?.generated_at);

  const countBySource = (source: string) =>
    Number(foodCounts.find((row) => row.source === source)?.count ?? 0);
  const totalFoods = FOOD_SOURCES.reduce((total, source) => total + countBySource(source.key), 0);
  const dbInfo = dbInfoQuery.data;

  return (
    <Panel>
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-coral">Източници</p>
        <h2 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">
          Източници и лицензи
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-ink/55">
          Хранителните данни идват от публични източници и собствени записи. Приложението не изпраща
          данни към тези сайтове — връзките се отварят само по твой избор и изискват интернет.
        </p>
      </div>

      <div className="mt-5 space-y-4">
        <section
          aria-labelledby="source-usda"
          className="rounded-2xl border border-ink/10 bg-white/50 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="source-usda" className="font-display text-xl font-semibold">
              USDA FoodData Central
            </h3>
            <Badge tone="forest">CC0 1.0</Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-ink/60">
            Общи храни, основни продукти и приготвени ястия (Foundation, SR Legacy, FNDDS),
            преобразувани в стойности за 100 г.
          </p>
          <p className="mt-2 text-sm leading-6 text-ink/60">
            Данните са публично достояние под{" "}
            <ExternalLink href="https://creativecommons.org/publicdomain/zero/1.0/">
              CC0 1.0
            </ExternalLink>
            . Официален източник:{" "}
            <ExternalLink href="https://fdc.nal.usda.gov/">USDA FoodData Central</ExternalLink>.
          </p>
        </section>

        <section
          aria-labelledby="source-off"
          className="rounded-2xl border border-ink/10 bg-white/50 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="source-off" className="font-display text-xl font-semibold">
              Open Food Facts
            </h3>
            <Badge tone="sun">ODbL 1.0 / DbCL 1.0</Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-ink/60">
            Пакетирани продукти, включително български, с баркодове и хранителни стойности за 100 г.
          </p>
          <p className="mt-2 text-sm leading-6 text-ink/70">
            Contains data from{" "}
            <ExternalLink href="https://world.openfoodfacts.org/">Open Food Facts</ExternalLink>,
            available under the{" "}
            <ExternalLink href="https://opendatacommons.org/licenses/odbl/1-0/">
              Open Database License
            </ExternalLink>
            .
          </p>
          <p className="mt-2 text-sm leading-6 text-ink/60">
            Съдържанието на Open Food Facts е под{" "}
            <ExternalLink href="https://opendatacommons.org/licenses/dbcl/1-0/">
              Database Contents License (DbCL) 1.0
            </ExternalLink>
            . Вграденият каталог е адаптирана база (kaltrak-db), производна на Open Food Facts; при
            публично разпространение важат условията за споделяне наравно (share-alike) на ODbL 1.0.
          </p>
        </section>

        <section
          aria-labelledby="source-user"
          className="rounded-2xl border border-ink/10 bg-white/50 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="source-user" className="font-display text-xl font-semibold">
              Собствени храни
            </h3>
            <Badge>Локални</Badge>
          </div>
          <p className="mt-2 text-sm leading-6 text-ink/60">
            Създадени от теб храни, рецепти и ястия. Не са част от външен лиценз, не се качват
            никъде и се включват в JSON резервното копие.
          </p>
        </section>
      </div>

      <section
        aria-labelledby="source-seed"
        className="mt-5 rounded-2xl border border-ink/10 bg-canvas/60 p-4 sm:p-5"
      >
        <h3 id="source-seed" className="font-display text-xl font-semibold">
          Вграден хранителен каталог
        </h3>
        {meta === null ? (
          <div className="mt-3">
            <Alert tone="info">
              Метаданните за вградения каталог още не са налични. Версията и датата на зареждане ще
              се появят след първото зареждане на seed данните.
            </Alert>
          </div>
        ) : null}
        <dl className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-white/60 px-3 py-2">
            <dt className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink/45">
              Версия на seed
            </dt>
            <dd className="mt-1 break-words text-sm font-semibold">{seedVersion ?? "—"}</dd>
          </div>
          <div className="rounded-xl bg-white/60 px-3 py-2">
            <dt className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink/45">
              Последно зареждане
            </dt>
            <dd className="mt-1 text-sm font-semibold">
              {lastLoaded ? formatBackupTimestamp(lastLoaded) : "—"}
            </dd>
          </div>
          <div className="rounded-xl bg-white/60 px-3 py-2">
            <dt className="text-[0.68rem] font-bold uppercase tracking-[0.12em] text-ink/45">
              Общо храни в индекса
            </dt>
            <dd className="mt-1 text-sm font-semibold">{formatNutrient(totalFoods)}</dd>
          </div>
        </dl>
        <ul className="mt-3 grid gap-2 sm:grid-cols-3">
          {FOOD_SOURCES.map((source) => (
            <li
              key={source.key}
              className="flex items-center justify-between gap-2 rounded-xl bg-white/60 px-3 py-2 text-sm"
            >
              <span className="min-w-0 text-ink/60">{source.label}</span>
              <span className="font-semibold">{formatNutrient(countBySource(source.key))}</span>
            </li>
          ))}
        </ul>
        {generatedAt ? (
          <p className="mt-3 text-xs text-ink/45">
            Seed генериран: {formatBackupTimestamp(generatedAt)}. Броят храни е от локалната база и
            може да се различава от записания при зареждане, ако каталогът е обновяван.
          </p>
        ) : null}
      </section>

      <div className="mt-5 rounded-2xl border border-ink/10 bg-white/50 p-4 text-sm leading-6">
        <p>
          <span className="text-ink/50">Версия на приложението:</span>{" "}
          <strong>{APP_VERSION}</strong>
        </p>
        <p>
          <span className="text-ink/50">Версия на схемата на базата:</span>{" "}
          <strong>{dbInfo ? dbInfo.schemaVersion : "…"}</strong>
          {dbInfo ? <span className="text-ink/45"> · SQLite {dbInfo.sqliteVersion}</span> : null}
        </p>
      </div>
    </Panel>
  );
}
