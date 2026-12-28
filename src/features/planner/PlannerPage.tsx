import { CalendarDays } from "lucide-react";
import { PlaceholderPage } from "../../components/PlaceholderPage";

export function PlannerPage() {
  return (
    <PlaceholderPage
      eyebrow="План"
      title="Седмицата, подготвена предварително"
      description="Тук ще подреждаш седмично меню от личните си рецепти и ще получаваш списък за пазаруване."
      icon={CalendarDays}
      upcoming={[
        "Седем дни с хранения и лесно преместване на рецепти.",
        "Дневни сборове на калории и макроси спрямо целите.",
        "Списък за пазаруване, групиран по продукт и мярка.",
      ]}
    />
  );
}
