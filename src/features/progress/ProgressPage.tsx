import { TrendingUp } from "lucide-react";
import { PlaceholderPage } from "../../components/PlaceholderPage";

export function ProgressPage() {
  return (
    <PlaceholderPage
      eyebrow="Напредък"
      title="Промените, които се виждат във времето"
      description="Тук ще следиш теглото, обиколките и водата, а графиките ще показват тенденциите."
      icon={TrendingUp}
      upcoming={[
        "Тегло и телесни мерки с история и графики.",
        "Вода в милилитри с бързи бутони за добавяне.",
        "Периоди от 7 и 30 дни без празни дни като нула.",
      ]}
    />
  );
}
