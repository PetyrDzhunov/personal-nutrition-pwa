import { AlertTriangle, LoaderCircle, RefreshCw } from "lucide-react";
import { Alert } from "../components/ui";
import { useRuntimeStore } from "./runtime";

export function RuntimeNotice() {
  const { phase, error, seedState, seedCount } = useRuntimeStore();

  if (phase === "blocked") {
    return (
      <div className="fixed inset-0 z-[100] grid place-items-center bg-canvas/95 p-6 backdrop-blur-sm">
        <section className="w-full max-w-lg rounded-[2rem] border border-ink/10 bg-paper p-6 text-center shadow-card sm:p-8">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-sun text-ink">
            <AlertTriangle className="size-5" aria-hidden="true" />
          </span>
          <h1 className="mt-5 font-display text-3xl font-semibold">Дневникът вече е отворен</h1>
          <p className="mt-3 text-sm leading-6 text-ink/60">
            Локалната база може да работи само в един активен раздел. Завърши работата си в другия
            раздел или го затвори, после опитай отново. Така данните ти остават защитени от
            едновременни промени.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-bold text-paper transition hover:bg-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Опитай отново
          </button>
        </section>
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="fixed inset-0 z-[100] grid place-items-center bg-canvas/95 p-6 backdrop-blur-sm">
        <section className="w-full max-w-lg rounded-[2rem] border border-ink/10 bg-paper p-6 shadow-card sm:p-8">
          <span className="grid size-12 place-items-center rounded-2xl bg-coral/15 text-coral">
            <AlertTriangle className="size-5" aria-hidden="true" />
          </span>
          <h1 className="mt-5 font-display text-3xl font-semibold">Базата не можа да се отвори</h1>
          <p className="mt-3 text-sm leading-6 text-ink/65">
            Приложението използва локално SQLite хранилище в браузъра. Отвори го в актуален Chrome,
            Edge, Firefox или Safari, без частен режим, и се увери, че има свободно място и достъп
            до хранилището на сайта. Данните не се изпращат към сървър.
          </p>
          {error ? (
            <p className="mt-3 break-words rounded-2xl bg-canvas p-3 font-mono text-xs text-ink/60">
              {error}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-bold text-paper transition hover:bg-forest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            Презареди
          </button>
        </section>
      </div>
    );
  }

  if (seedState === "loading") {
    return (
      <Alert tone="info">
        <span className="inline-flex items-center gap-2">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          Зареждам хранителната база в локалното хранилище. Това се случва само веднъж.
        </span>
      </Alert>
    );
  }

  if (seedState === "missing") {
    return (
      <Alert tone="warning">
        Вградената хранителна база още не е налична в тази версия. Можеш да ползваш дневника и да
        създадеш собствени храни, рецепти и ястия от „Храни“.
      </Alert>
    );
  }

  if (seedState === "error") {
    return (
      <Alert tone="warning">
        Хранителната база не успя да се зареди. Собствените храни и дневникът продължават да
        работят. Презареди приложението, за да опиташ отново.
      </Alert>
    );
  }

  if (seedState === "imported" || seedState === "skipped") {
    return (
      <p className="text-xs font-medium text-ink/45" aria-live="polite">
        Хранителна база: {seedCount.toLocaleString("bg-BG")} записа в локалния индекс.
      </p>
    );
  }

  return null;
}
