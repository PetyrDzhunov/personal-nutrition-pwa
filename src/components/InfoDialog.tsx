import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

type InfoDialogProps = {
  children: ReactNode;
};

export function InfoDialog({ children }: InfoDialogProps) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="inline-flex items-center justify-center gap-2 rounded-full border border-paper/25 px-5 py-3 text-sm font-semibold text-paper transition hover:border-paper/50 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sun"
        >
          {children}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/70 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-[2rem] bg-paper p-6 text-ink shadow-2xl focus:outline-none sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-coral">
                Личен проект
              </p>
              <Dialog.Title className="mt-2 font-display text-3xl leading-tight">
                За този дневник
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Затвори"
                className="grid size-10 shrink-0 place-items-center rounded-full bg-canvas text-ink transition hover:bg-sun focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          <Dialog.Description className="mt-4 text-sm leading-6 text-ink/70">
            Самостоятелно приложение за лично проследяване на храненето. Не копира MyFitnessPal и не
            използва негови данни, API-та или марка.
          </Dialog.Description>

          <ul className="mt-5 space-y-3 text-sm leading-6 text-ink/75">
            <li>Данните остават на устройството ти — без акаунт и без облак.</li>
            <li>Първата версия работи офлайн и няма реклами или абонаменти.</li>
            <li>Хранителните стойности са ориентировъчни и не са медицински съвет.</li>
            <li>Източници: USDA FoodData Central, Open Food Facts и собствени храни.</li>
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
