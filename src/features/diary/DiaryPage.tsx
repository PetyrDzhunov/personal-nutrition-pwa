import { BookOpen } from "lucide-react";
import { PlaceholderPage } from "../../components/PlaceholderPage";

export function DiaryPage() {
  return (
    <PlaceholderPage
      eyebrow="Дневник"
      title="Храненията, подредени"
      description="Тук ще записваш храните и напитките си по хранения, с порции, калории и макроси."
      icon={BookOpen}
      upcoming={[
        "Дневен и седмичен изглед с избор на дата.",
        "Запис на храна с грамове, порции и бързо добавяне.",
        "Калории, макроси и фибри спрямо личните цели.",
      ]}
    />
  );
}
