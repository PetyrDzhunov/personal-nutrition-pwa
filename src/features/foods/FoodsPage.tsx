import { Utensils } from "lucide-react";
import { PlaceholderPage } from "../../components/PlaceholderPage";

export function FoodsPage() {
  return (
    <PlaceholderPage
      eyebrow="Храни"
      title="От етикета до дневника"
      description="Тук ще търсиш български и международни храни, да сканираш баркод и да добавяш собствени продукти."
      icon={Utensils}
      upcoming={[
        "Търсене в USDA, Open Food Facts и личната база.",
        "Баркод скенер с ръчно въвеждане при липсващ продукт.",
        "Собствени храни, рецепти и ястия с точни стойности за 100 г.",
      ]}
    />
  );
}
