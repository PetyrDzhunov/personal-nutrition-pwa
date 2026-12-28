import { Leaf, Settings, WifiOff } from "lucide-react";
import { NavLink, Outlet } from "react-router-dom";
import { navItems } from "./navigation";
import { RuntimeNotice } from "./RuntimeNotice";

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return [
    "inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
    isActive ? "bg-ink text-paper shadow-sm" : "text-ink/70 hover:bg-ink/5 hover:text-ink",
  ].join(" ");
}

function mobileNavLinkClass({ isActive }: { isActive: boolean }): string {
  return [
    "flex min-w-0 flex-col items-center gap-1 rounded-2xl px-1 py-2 text-[0.66rem] font-semibold leading-none transition-colors",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral",
    isActive ? "bg-forest/10 text-forest" : "text-ink/55 hover:text-ink",
  ].join(" ");
}

export function AppShell() {
  return (
    <div className="relative min-h-dvh overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-28 top-24 size-72 rounded-full bg-sun/25 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 top-[28rem] size-80 rounded-full bg-coral/15 blur-3xl"
      />

      <div className="relative mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-4 pb-28 pt-5 sm:px-6 md:px-8 md:pb-10">
        <header className="flex items-center justify-between gap-4 rounded-[2rem] border border-ink/10 bg-paper/75 px-4 py-3 shadow-[0_16px_40px_-30px_rgb(21_59_47_/_0.45)] backdrop-blur-xl sm:px-5">
          <NavLink
            to="/"
            aria-label="Хранителен дневник — начало"
            className="group flex min-w-0 items-center gap-3 rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-coral"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-coral text-paper shadow-[0_10px_24px_-12px_rgb(231_111_81_/_0.9)] transition-transform group-hover:-rotate-6">
              <Leaf className="size-5" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-display text-lg font-semibold leading-tight sm:text-xl">
                Хранителен дневник
              </span>
              <span className="mt-0.5 block text-[0.68rem] font-medium uppercase tracking-[0.18em] text-ink/50">
                Личен. Локален. Твой.
              </span>
            </span>
          </NavLink>

          <nav
            aria-label="Основна навигация"
            className="hidden items-center gap-1 rounded-full border border-ink/10 bg-white/50 p-1 md:flex"
          >
            {navItems.map(({ to, label, end }) => (
              <NavLink key={to} to={to} end={end} className={navLinkClass}>
                {label}
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden items-center gap-2 rounded-full bg-forest/8 px-3.5 py-2 text-xs font-semibold text-forest lg:inline-flex">
              <WifiOff className="size-3.5" aria-hidden="true" />
              Локални данни
            </span>
            <NavLink
              to="/settings"
              aria-label="Настройки"
              title="Настройки"
              className={({ isActive }) =>
                `grid size-11 place-items-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral ${
                  isActive ? "bg-ink text-paper" : "text-ink/60 hover:bg-ink/5 hover:text-ink"
                }`
              }
            >
              <Settings className="size-5" aria-hidden="true" />
            </NavLink>
          </div>
        </header>

        <main className="flex-1 py-6 md:py-9">
          <div className="mb-4 empty:hidden">
            <RuntimeNotice />
          </div>
          <Outlet />
        </main>

        <footer className="hidden items-center justify-between gap-4 border-t border-ink/10 pt-5 text-xs text-ink/45 md:flex">
          <span>Личен хранителен дневник · без реклами и абонаменти</span>
          <span>Работи офлайн · данните остават на устройството</span>
        </footer>
      </div>

      <nav
        aria-label="Мобилна навигация"
        className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-5 gap-0.5 rounded-[1.75rem] border border-ink/10 bg-paper/90 p-2 shadow-[0_20px_50px_-20px_rgb(21_59_47_/_0.55)] backdrop-blur-xl md:hidden"
        style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
      >
        {navItems.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={mobileNavLinkClass}>
            <Icon className="size-5" aria-hidden="true" />
            <span className="max-w-full truncate">{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
