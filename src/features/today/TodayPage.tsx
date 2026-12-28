import { ArrowRight, Info } from "lucide-react";
import { Link } from "react-router-dom";
import { InfoDialog } from "../../components/InfoDialog";
import { formatLongDate } from "../../lib/dates";

const upcoming = [
  {
    title: "Хранителна база",
    description: "Български продукти, USDA, Open Food Facts и собствен баркод скенер.",
  },
  {
    title: "Дневник и макроси",
    description: "Хранения, порции, калории и макроси без скрити такси.",
  },
  {
    title: "Рецепти и седмичен план",
    description: "Собствени рецепти, план на храненията и списък за пазаруване.",
  },
];

export function TodayPage() {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]">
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
            Личен хранителен дневник, който живее на устройството ти. Без абонаменти, реклами и чужд
            сървър.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              to="/diary"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-sun px-5 py-3 text-sm font-bold text-ink transition hover:bg-[#f7d170] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-paper"
            >
              Отвори дневника
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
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

      <aside className="flex flex-col rounded-[2.25rem] border border-ink/10 bg-paper/80 p-6 shadow-[0_24px_60px_-40px_rgb(21_59_47_/_0.4)] backdrop-blur-sm sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-coral">
          Основата е готова
        </p>
        <h2 className="mt-3 font-display text-3xl leading-tight sm:text-4xl">Какво следва</h2>
        <p className="mt-3 text-sm leading-6 text-ink/60">
          Следващите стъпки превръщат този първи екран в пълноценен личен дневник.
        </p>

        <ol className="mt-6 space-y-5">
          {upcoming.map((item, index) => (
            <li key={item.title} className="flex gap-4">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-canvas font-display text-sm font-bold text-forest">
                {index + 1}
              </span>
              <span>
                <span className="block text-sm font-bold text-ink">{item.title}</span>
                <span className="mt-1 block text-sm leading-6 text-ink/55">{item.description}</span>
              </span>
            </li>
          ))}
        </ol>

        <div className="mt-auto pt-8 text-xs leading-5 text-ink/45">
          Първата версия е в активна разработка. Интерфейсът е на български, а данните остават
          локални.
        </div>
      </aside>
    </div>
  );
}
