import { Alert, AppDialog } from "../../components/ui";
import { ProfileForm } from "./ProfileForm";
import { useProfileBundle } from "./useProfileBundle";

export type OnboardingDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

function OnboardingBody({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const bundle = useProfileBundle();

  if (bundle.isLoading) {
    return <p className="py-4 text-sm text-ink/55">Зареждам данните за профила…</p>;
  }

  if (bundle.isError) {
    return (
      <div className="space-y-3">
        <Alert tone="danger">
          Данните за профила не можаха да се заредят. Провери дали хранилището на браузъра е
          достъпно и опитай отново.
        </Alert>
        <button
          type="button"
          onClick={() => void bundle.refetch()}
          className="inline-flex min-h-11 items-center justify-center rounded-full border border-ink/15 bg-paper px-4 py-2 text-sm font-bold text-ink transition hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral"
        >
          Опитай отново
        </button>
      </div>
    );
  }

  return (
    <ProfileForm
      mode="onboarding"
      profile={bundle.profile}
      activeGoal={bundle.activeGoal}
      latestWeight={bundle.latestWeight}
      earliestWeight={bundle.earliestWeight}
      onSaved={onDone}
      onCancel={onCancel}
    />
  );
}

/**
 * Първоначална настройка: профил, начално тегло, първа цел и onboarding_complete.
 * Отваря се само по изрично действие (например бутон в началния екран).
 */
export function OnboardingDialog({ open, onOpenChange }: OnboardingDialogProps) {
  return (
    <AppDialog
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="Начална настройка"
      description="Няколко въпроса за тялото и целта ти. Всичко остава на това устройство и можеш да го промениш по всяко време."
    >
      {open ? (
        <OnboardingBody onDone={() => onOpenChange(false)} onCancel={() => onOpenChange(false)} />
      ) : null}
    </AppDialog>
  );
}
