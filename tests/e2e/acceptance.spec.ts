import { expect as baseExpect, type Page, test } from "@playwright/test";
import {
  addFoodToDiary,
  createOwnFood,
  createRecipe,
  defaultProfile,
  displayDate,
  escapeRegex,
  expectOnlyLocalRequests,
  fillProfileForm,
  localIsoDate,
  onboardViaSettings,
  openApp,
  openDiary,
  quickAdd,
  readDownload,
  selectOptionByText,
  uniqueTag,
  waitForAppReady,
  watchRequests,
} from "./helpers";

// SQLite WASM + seed (21 611 храни) + няколко навигации: 5 s по подразбиране е твърде малко за CI.
const expect = baseExpect.configure({ timeout: 10_000 });

type BackupShape = {
  format: string;
  version: number;
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  data: {
    profile: Array<{ display_name: string | null }>;
    goals: Array<{ calories: number }>;
    userFoods: Array<{ source: string; name: string; kcal_100g: number }>;
    recipes: Array<{ name: string; ingredients: unknown[] }>;
    diaryEntries: Array<{ label: string; kcal: number; protein_g: number }>;
    weights: Array<{ weight_kg: number }>;
    measurements: Array<{ type: string; value_cm: number }>;
    waterLogs: Array<{ amount_ml: number }>;
    mealPlans: Array<{ items: unknown[] }>;
    groceryItems: Array<{ name: string; quantity: number | null; unit: string | null }>;
  };
};

async function downloadCsv(page: Page, kind: string) {
  await page.getByLabel("Какво да изтегля", { exact: true }).selectOption(kind);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Изтегли CSV", exact: true }).click(),
  ]);
  return readDownload(download);
}

test("онбординг: профил, изчислени цели, ръчна промяна и източници", async ({ page }) => {
  test.setTimeout(180_000);
  const requests = watchRequests(page);
  const tag = uniqueTag();
  const name = `Е2Е ${tag}`;
  const setup = defaultProfile(name, "Начално тегло (кг)");

  await openApp(page);
  await expect(page.getByRole("heading", { level: 1, name: /Яснота за всеки ден/i })).toBeVisible();

  await page.getByRole("button", { name: "Настрой профила и целите" }).click();
  const dialog = page.getByRole("dialog", { name: "Начална настройка", exact: true });
  await expect(dialog).toBeVisible();
  await fillProfileForm(dialog, setup);

  // Mifflin–St Jeor: 10×65 + 6.25×165 − 5×30 − 161 = 1370.25; ×1.55 = 2123.89; закръглено на 10 → 2120.
  await expect(
    dialog.getByText(/BMR 1\s?370 kcal → TDEE 2\s?124 kcal → препоръчана цел 2\s?120 kcal/),
  ).toBeVisible();

  // Ръчна цел под 1200 kcal за жена → ясно предупреждение.
  const caloriesInput = dialog.getByLabel("Калорийна цел (kcal)", { exact: true });
  await caloriesInput.fill("1100");
  await expect(dialog.getByText("Ръчна цел", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/Целта е под 1200 kcal/)).toBeVisible();

  await dialog.getByRole("button", { name: /Използвай препоръчаната/ }).click();
  await expect(caloriesInput).toHaveValue("2120");
  await expect(dialog.getByText(/Целта е под 1200 kcal/)).toHaveCount(0);

  await dialog.getByRole("button", { name: "Запази и започни" }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole("link", { name: "Отвори дневника" })).toBeVisible();
  await expect(
    page.getByText(new RegExp(`Днес е \\d{2}\\.\\d{2}\\.\\d{4}, ${escapeRegex(name)}\\.`)),
  ).toBeVisible();
  await expect(page.getByText(/Цел:\s*2\s?120\s*kcal/)).toBeVisible();

  await page.reload();
  await waitForAppReady(page);
  await expect(
    page.getByText(new RegExp(`Днес е \\d{2}\\.\\d{2}\\.\\d{4}, ${escapeRegex(name)}\\.`)),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Отвори дневника" })).toBeVisible();

  await page.getByRole("link", { name: "Настройки", exact: true }).click();
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.getByRole("heading", { name: "Твоите числа", exact: true })).toBeVisible();
  await expect(page.getByLabel("Псевдоним (по избор)", { exact: true })).toHaveValue(name);
  await expect(page.getByLabel("Възраст (години)", { exact: true })).toHaveValue("30");
  await expect(page.getByLabel("Ръст (см)", { exact: true })).toHaveValue("165");
  await expect(page.getByLabel("Текущо тегло (кг)", { exact: true })).toHaveValue("65");
  await expect(page.getByLabel("Цел", { exact: true })).toHaveValue("maintain");
  await expect(page.getByLabel("Ниво на активност", { exact: true })).toHaveValue("moderate");
  await expect(page.getByLabel("Седмично темпо (кг)", { exact: true })).toHaveValue("0");
  await expect(page.getByLabel("Целево тегло (кг, по избор)", { exact: true })).toHaveValue("60");
  await expect(page.getByLabel("Дневна цел за вода (мл)", { exact: true })).toHaveValue("2500");
  await expect(page.getByLabel("Калорийна цел (kcal)", { exact: true })).toHaveValue("2120");
  await expect(page.getByLabel("Протеин — грамове", { exact: true })).toHaveValue("132.5");
  await expect(page.getByLabel("Въглехидрати — грамове", { exact: true })).toHaveValue("238.5");
  await expect(page.getByLabel("Мазнини — грамове", { exact: true })).toHaveValue("70.7");
  await expect(page.getByText(/Начално тегло: 65 кг \(\d{2}\.\d{2}\.\d{4}\)/)).toBeVisible();

  // Ръчна промяна на целта и запазване.
  await page.getByLabel("Калорийна цел (kcal)", { exact: true }).fill("2050");
  await expect(page.getByLabel("Протеин — грамове", { exact: true })).toHaveValue("128.1");
  await expect(page.getByLabel("Въглехидрати — грамове", { exact: true })).toHaveValue("230.6");
  await expect(page.getByLabel("Мазнини — грамове", { exact: true })).toHaveValue("68.3");
  await page.getByRole("button", { name: "Запази профила и целите", exact: true }).click();
  await expect(
    page.getByText("Профилът, целите и теглото за днес са запазени.", { exact: true }),
  ).toBeVisible();

  await page.reload();
  await waitForAppReady(page);
  await expect(page.getByRole("heading", { name: "Твоите числа", exact: true })).toBeVisible();
  await expect(page.getByLabel("Калорийна цел (kcal)", { exact: true })).toHaveValue("2050");
  await expect(page.getByLabel("Протеин — грамове", { exact: true })).toHaveValue("128.1");
  await expect(page.getByLabel("Въглехидрати — грамове", { exact: true })).toHaveValue("230.6");
  await expect(page.getByLabel("Мазнини — грамове", { exact: true })).toHaveValue("68.3");
  await expect(page.getByLabel("Псевдоним (по избор)", { exact: true })).toHaveValue(name);
  await expect(page.getByText("Цели във времето", { exact: true })).toBeVisible();
  await expect(page.getByText(/2\s?050 kcal/).first()).toBeVisible();

  // Източници и лицензи.
  await page.getByRole("tab", { name: "Източници", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Източници и лицензи", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "USDA FoodData Central", level: 3 }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Open Food Facts", level: 3 })).toBeVisible();
  await expect(
    page.getByText(
      /Contains data from\s+Open Food Facts,\s+available under the\s+Open Database License/,
    ),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Food Facts", exact: true })).toHaveAttribute(
    "href",
    "https://world.openfoodfacts.org/",
  );
  await expect(
    page.getByRole("link", { name: "Open Database License", exact: true }),
  ).toHaveAttribute("href", "https://opendatacommons.org/licenses/odbl/1-0/");

  expectOnlyLocalRequests(requests);
});

test("търсене: USDA на български, OFF български продукт, баркод и липсващ баркод", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const requests = watchRequests(page);
  await openApp(page);

  await page.getByRole("link", { name: "Храни", exact: true }).click();
  await expect(page).toHaveURL(/#\/foods$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "От етикета до дневника" }),
  ).toBeVisible();

  // USDA чрез български псевдоним „ябълка“.
  const search = page.getByRole("searchbox", { name: "Търсене", exact: true });
  await search.fill("ябълка");
  const appleCard = page.getByRole("article").filter({ hasText: "Apples" }).first();
  await expect(appleCard).toBeVisible();
  await expect(appleCard.getByText("USDA", { exact: true })).toBeVisible();
  await expect(appleCard.getByText("За 100 г:", { exact: true })).toBeVisible();
  await expect(appleCard).toContainText("Енергия:");
  await expect(appleCard).toContainText("Протеин:");
  await expect(appleCard).toContainText(/kcal/);
  await expect(appleCard).toContainText(/Последна промяна: \d{2}\.\d{2}\.\d{4}/);

  // OFF български продукт чрез кирилично търсене с филтър по източник.
  await page.getByLabel("Източник", { exact: true }).selectOption("off");
  await search.fill("мляко");
  const offMilkCard = page.getByRole("article").filter({ hasText: /мляко/i }).first();
  await expect(offMilkCard).toBeVisible();
  await expect(offMilkCard.getByText("Open Food Facts", { exact: true })).toBeVisible();
  await expect(offMilkCard.getByText("За 100 г:", { exact: true })).toBeVisible();

  // Реален български баркод от seed-а (OFF) → детайли с източник и стойности за 100 г.
  const barcodeInput = page.getByLabel("Ръчен баркод", { exact: true });
  await barcodeInput.fill("0380021234577");
  await page.getByRole("button", { name: "Намери", exact: true }).click();
  const detail = page.getByRole("dialog", {
    name: "Кисело мляко Родопчанка 3.8%",
    exact: true,
  });
  await expect(detail).toBeVisible();
  await expect(detail.getByText("Open Food Facts", { exact: true })).toBeVisible();
  await expect(detail.getByText("0380021234577", { exact: true })).toBeVisible();
  await expect(detail.getByText("70 kcal", { exact: true }).first()).toBeVisible();
  await expect(detail.getByText("3,4 г", { exact: true }).first()).toBeVisible();
  await expect(detail.getByText("5,6 г", { exact: true }).first()).toBeVisible();
  await expect(detail.getByText("3,8 г", { exact: true }).first()).toBeVisible();
  await detail.getByRole("button", { name: "Затвори", exact: true }).click();
  await expect(detail).toBeHidden();
  await expect(page.getByText(/Намерена храна:\s*Кисело мляко Родопчанка 3\.8%/)).toBeVisible();

  // Липсващ баркод → ясно съобщение и създаване на собствена храна с попълнен баркод.
  await barcodeInput.fill("9999999999999");
  await page.getByRole("button", { name: "Намери", exact: true }).click();
  await expect(page.getByText(/Няма намерен продукт с баркод\s*9999999999999/)).toBeVisible();
  await page.getByRole("button", { name: "Създай храна с този баркод", exact: true }).click();
  const ownDialog = page.getByRole("dialog", { name: "Нова храна", exact: true });
  await expect(ownDialog).toBeVisible();
  await expect(ownDialog.getByLabel("Баркод", { exact: true })).toHaveValue("9999999999999");
  await ownDialog.getByRole("button", { name: "Отказ", exact: true }).click();
  await expect(ownDialog).toBeHidden();
  await expect(page.getByRole("tab", { name: "Собствени храни", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  expectOnlyLocalRequests(requests);
});

test("дневник: Quick Add 350 kcal, храна 150 г, persistence и snapshot след редакция", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const tag = uniqueTag();
  const quickLabel = `Е2Е бързо ${tag}`;
  const foodName = `Е2Е Храна ${tag}`;

  await openApp(page);
  await openDiary(page);

  // Добавки: отметките са в горната част на дневника и се пазят по дата.
  const creatine = page.getByRole("checkbox", { name: "Креатин", exact: true });
  await expect(creatine).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Магнезий", exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Витамин D3", exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Омега 3", exact: true })).toBeVisible();
  await creatine.check();
  await expect(creatine).toBeChecked();
  await expect(page.getByText("1 от 4", { exact: true })).toBeVisible();

  // Отметката е само за избрания ден.
  await page.getByRole("button", { name: "Предишен ден", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Креатин", exact: true })).not.toBeChecked();
  await page.getByRole("button", { name: "Днес", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Креатин", exact: true })).toBeChecked();

  // Quick Add: 350 kcal и 20 г протеин за днес.
  await quickAdd(page, {
    meal: "Обяд",
    label: quickLabel,
    kcal: "350",
    protein: "20",
    carbs: "30",
    fat: "10",
  });
  const lunch = page.getByRole("region", { name: "Хранене: Обяд", exact: true });
  await expect(lunch.getByText(quickLabel, { exact: true })).toBeVisible();
  await expect(lunch.getByText("Калории 350 kcal", { exact: true })).toBeVisible();
  await expect(lunch.getByText("Протеин 20 г", { exact: true })).toBeVisible();
  await expect(lunch.getByText("350 kcal · 1 запис", { exact: true })).toBeVisible();

  // Собствена храна: 200 kcal / 100 г, протеин 10 г / 100 г, без порции.
  await createOwnFood(page, {
    name: foodName,
    kcal: "200",
    protein: "10",
    carbs: "20",
    fat: "5",
    fiber: "2",
    sugars: "3",
    sodium: "40",
  });
  const foodCard = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: foodName, exact: true }) });
  await expect(foodCard.getByText("200 kcal", { exact: true })).toBeVisible();

  // 150 г × 200 kcal/100 г = 300 kcal; 150 г × 10 г/100 г = 15 г протеин.
  await openDiary(page);
  await addFoodToDiary(page, "Обяд", foodName, "150");

  // След запис храната се появява първа в „Често използвани“ при следващо добавяне.
  await lunch.getByRole("button", { name: "Добави храна", exact: true }).click();
  const frequentDialog = page.getByRole("dialog", {
    name: "Добавяне към дневника",
    exact: true,
  });
  const frequent = frequentDialog.getByRole("region", {
    name: "Често използвани храни",
    exact: true,
  });
  await expect(
    frequent.getByRole("button", { name: new RegExp(escapeRegex(foodName)) }),
  ).toBeVisible();
  await frequentDialog.getByRole("button", { name: "Затвори", exact: true }).first().click();
  await expect(frequentDialog).toBeHidden();

  await expect(lunch.getByText(foodName, { exact: true })).toBeVisible();
  // „150 г“ се показва и като детайл, и като количество на записа.
  await expect(lunch.getByText("150 г", { exact: true }).first()).toBeVisible();
  await expect(lunch.getByText("Калории 300 kcal", { exact: true })).toBeVisible();
  await expect(lunch.getByText("Протеин 15 г", { exact: true })).toBeVisible();
  await expect(lunch.getByText("650 kcal · 2 записа", { exact: true })).toBeVisible();

  // Persistence след презареждане.
  await page.reload();
  await waitForAppReady(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "Храненията, подредени" }),
  ).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Креатин", exact: true })).toBeChecked();
  await expect(lunch.getByText(foodName, { exact: true })).toBeVisible();
  await expect(lunch.getByText("Калории 300 kcal", { exact: true })).toBeVisible();
  await expect(lunch.getByText("Калории 350 kcal", { exact: true })).toBeVisible();
  await expect(lunch.getByText("650 kcal · 2 записа", { exact: true })).toBeVisible();

  // Редакция на собствената храна: старият дневников запис не трябва да се променя.
  await page.getByRole("link", { name: "Храни", exact: true }).click();
  await page.getByRole("tab", { name: "Собствени храни", exact: true }).click();
  const editCard = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: foodName, exact: true }) });
  await expect(editCard).toBeVisible();
  await editCard.getByRole("button", { name: "Редактирай", exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Редакция на храна", exact: true });
  await expect(editDialog).toBeVisible();
  await editDialog.getByLabel("Калории за 100 г (kcal) *", { exact: true }).fill("250");
  await editDialog.getByLabel("Протеин (г)", { exact: true }).fill("12");
  await editDialog.getByRole("button", { name: "Запази промените", exact: true }).click();
  await expect(editDialog).toBeHidden();
  await expect(page.getByText(`Храната „${foodName}“ е обновена.`, { exact: true })).toBeVisible();
  await expect(editCard.getByText("250 kcal", { exact: true })).toBeVisible();
  await expect(editCard.getByText("12 г", { exact: true })).toBeVisible();

  await openDiary(page);
  await expect(lunch.getByText(foodName, { exact: true })).toBeVisible();
  await expect(lunch.getByText("Калории 300 kcal", { exact: true })).toBeVisible();
  await expect(lunch.getByText("Протеин 15 г", { exact: true })).toBeVisible();
  await expect(lunch.getByText("650 kcal · 2 записа", { exact: true })).toBeVisible();
  await expect(lunch.getByText(/375 kcal/)).toHaveCount(0);
});

test("рецепта: 3 съставки за 4 порции, 1 порция и 2 порции в дневника (snapshot)", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const tag = uniqueTag();
  const recipeName = `Е2Е Рецепта ${tag}`;

  await openApp(page);
  await createRecipe(page, {
    name: recipeName,
    servings: "4",
    ingredients: [
      {
        name: "брашно",
        grams: "400",
        kcalPer100: "300",
        proteinPer100: "10",
        carbsPer100: "60",
        fatPer100: "1",
        fiberPer100: "2",
      },
      {
        name: "захар",
        grams: "100",
        kcalPer100: "400",
        proteinPer100: "0",
        carbsPer100: "100",
        fatPer100: "0",
        fiberPer100: "0",
      },
      {
        name: "масло",
        grams: "100",
        kcalPer100: "700",
        proteinPer100: "0",
        carbsPer100: "0",
        fatPer100: "80",
        fiberPer100: "0",
      },
    ],
  });

  // Общо 2300 kcal / 4 = 575 kcal на порция; 40 г протеин / 4 = 10 г.
  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: recipeName, exact: true }) });
  await expect(card).toBeVisible();
  await expect(card.getByText("4 порции", { exact: true })).toBeVisible();
  await expect(card.getByText("575 kcal", { exact: true })).toBeVisible();
  await expect(card.getByText("10 г", { exact: true })).toBeVisible();
  await expect(card.getByText("85 г", { exact: true })).toBeVisible();
  await expect(card.getByText("21 г", { exact: true })).toBeVisible();
  await expect(card.getByText("2 г", { exact: true })).toBeVisible();
  await expect(card.getByText(/брашно — 400 г, 1\s?200 kcal/)).toBeVisible();

  // 2 порции в дневника: 1150 kcal, 20 г протеин, 170 г въглехидрати, 42 г мазнини.
  await card.getByRole("button", { name: "Добави в дневник", exact: true }).click();
  const addDialog = page.getByRole("dialog", {
    name: `Добави „${recipeName}“ в дневника`,
    exact: true,
  });
  await expect(addDialog).toBeVisible();
  await addDialog.getByLabel("Брой порции", { exact: true }).fill("2");
  await expect(addDialog.getByText("За 2 порции", { exact: true })).toBeVisible();
  await expect(addDialog.getByText(/1\s?150 kcal/)).toBeVisible();
  await expect(addDialog.getByText("20 г", { exact: true })).toBeVisible();
  await expect(addDialog.getByText("170 г", { exact: true })).toBeVisible();
  await expect(addDialog.getByText("42 г", { exact: true })).toBeVisible();
  await addDialog.getByRole("button", { name: "Добави в дневник", exact: true }).click();
  await expect(addDialog).toBeHidden();
  await expect(
    page.getByText(
      new RegExp(
        `Записът „${escapeRegex(recipeName)}“ е добавен в дневника за \\d{2}\\.\\d{2}\\.\\d{4}\\.`,
      ),
    ),
  ).toBeVisible();

  await openDiary(page);
  const lunch = page.getByRole("region", { name: "Хранене: Обяд", exact: true });
  await expect(lunch.getByText(recipeName, { exact: true })).toBeVisible();
  await expect(lunch.getByText("2 порц. от рецепта", { exact: true })).toBeVisible();
  await expect(lunch.getByText(/Калории 1\s?150 kcal/)).toBeVisible();
  await expect(lunch.getByText("Протеин 20 г", { exact: true })).toBeVisible();
  await expect(lunch.getByText("Въглехидрати 170 г", { exact: true })).toBeVisible();
  await expect(lunch.getByText("Мазнини 42 г", { exact: true })).toBeVisible();

  // Редакция на рецептата (брашно 400 → 800 г): новата стойност е 875 kcal/порция,
  // но записаните 2 порции в дневника остават 1150 kcal (моментна снимка).
  await page.getByRole("link", { name: "Храни", exact: true }).click();
  await page.getByRole("tab", { name: "Рецепти", exact: true }).click();
  const editCard = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: recipeName, exact: true }) });
  await editCard.getByRole("button", { name: "Редактирай", exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Редакция на рецепта", exact: true });
  await expect(editDialog).toBeVisible();
  await editDialog.getByLabel("Грамове", { exact: true }).first().fill("800");
  await expect(editDialog.getByText(/За 1 порция \(от 4\)/)).toBeVisible();
  await editDialog.getByRole("button", { name: "Запази промените", exact: true }).click();
  await expect(editDialog).toBeHidden();
  await expect(
    page.getByText(`Рецептата „${recipeName}“ е обновена.`, { exact: true }),
  ).toBeVisible();
  await expect(editCard.getByText("875 kcal", { exact: true })).toBeVisible();

  await openDiary(page);
  await expect(lunch.getByText(/Калории 1\s?150 kcal/)).toBeVisible();
  await expect(lunch.getByText("Протеин 20 г", { exact: true })).toBeVisible();
  await expect(lunch.getByText("Въглехидрати 170 г", { exact: true })).toBeVisible();
});

test("напредък: тегло, мярка, вода, графики и persistence", async ({ page }) => {
  test.setTimeout(180_000);
  const tag = uniqueTag();
  const today = localIsoDate();
  const todayLabel = displayDate(today);

  await openApp(page);
  await openDiary(page);
  // Поне един запис в дневника, за да се покаже таблицата с дни в графика.
  await quickAdd(page, {
    meal: "Закуска",
    label: `Е2Е Ден ${tag}`,
    kcal: "350",
    protein: "20",
  });

  await page.getByRole("link", { name: "Напредък", exact: true }).click();
  await expect(page).toHaveURL(/#\/progress$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Промените, които се виждат във времето" }),
  ).toBeVisible();

  // Тегло за днес.
  await expect(page.getByRole("heading", { name: "Ново тегло", exact: true })).toBeVisible();
  await page.getByLabel("Тегло (кг)", { exact: true }).fill("70,5");
  await page.getByLabel("Бележка (по избор)", { exact: true }).fill("Е2Е сутрин");
  await page.getByRole("button", { name: "Запиши теглото", exact: true }).click();
  await expect(
    page.getByText(`Теглото за ${todayLabel} е записано.`, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("70,5 кг", { exact: true })).toBeVisible();
  await expect(page.getByText("Е2Е сутрин", { exact: true })).toBeVisible();

  // Мярка: талия.
  await page.getByRole("tab", { name: "Мерки", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Нова мярка", exact: true })).toBeVisible();
  await page.getByLabel("Вид мярка", { exact: true }).selectOption("waist");
  await page.getByLabel("Стойност (см)", { exact: true }).fill("82,5");
  await page.getByRole("button", { name: "Запиши мярката", exact: true }).click();
  await expect(
    page.getByText(`Записана е мярка „Талия“ за ${todayLabel}.`, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("82,5 см", { exact: true })).toBeVisible();

  // Вода: +250 и +500 = 750 мл от цел 2500 мл (от профила по подразбиране в този тест няма,
  // затова целта е 2000 мл по подразбиране).
  await page.getByRole("tab", { name: "Вода", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: `Вода за ${todayLabel}`, exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "+250 мл", exact: true }).click();
  await expect(
    page.getByText(`Добавени са 250 мл за ${todayLabel}.`, { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "+500 мл", exact: true }).click();
  await expect(
    page.getByText(`Добавени са 500 мл за ${todayLabel}.`, { exact: true }),
  ).toBeVisible();
  const waterProgress = page.getByRole("progressbar", {
    name: new RegExp(`Вода за ${escapeRegex(todayLabel)}: 750 от 2\\s?000 мл`),
  });
  await expect(waterProgress).toBeVisible();

  // Графики: всички секции се показват, празните дни в таблицата са „няма запис“.
  await page.getByRole("tab", { name: "Графики", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Тенденция на теглото", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Калории и макроси по дни", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Вода по дни", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Мерки по дни", exact: true })).toBeVisible();
  await expect(page.getByText("Няма записи за тегло в избрания период")).toHaveCount(0);
  await expect(page.getByText("Няма записи за вода в избрания период")).toHaveCount(0);
  await expect(page.getByText("Няма мерки в избрания период")).toHaveCount(0);
  await expect(page.locator(".recharts-surface").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Дни в периода", exact: true })).toBeVisible();
  const todayRow = page.getByRole("row").filter({ hasText: todayLabel });
  await expect(todayRow).toContainText("350");
  await expect(page.getByRole("cell", { name: "няма запис", exact: true })).toHaveCount(6);

  // Persistence след презареждане.
  await page.reload();
  await waitForAppReady(page);
  await expect(page.getByRole("heading", { name: "Редакция на тегло", exact: true })).toBeVisible();
  await expect(page.getByText("70,5 кг", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Мерки", exact: true }).click();
  await expect(page.getByText("82,5 см", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Вода", exact: true }).click();
  await expect(
    page.getByRole("progressbar", {
      name: new RegExp(`Вода за ${escapeRegex(todayLabel)}: 750 от 2\\s?000 мл`),
    }),
  ).toBeVisible();
});

test("планер: две рецепти, дневни сборове, помощник без AI, пазаруване и клипборд", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const requests = watchRequests(page);
  // Мок на клипборда, за да проверим реалния текст, който приложението копира.
  await page.addInitScript(() => {
    const holder = window as Window & { __e2eCopiedText?: string };
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          holder.__e2eCopiedText = text;
        },
      },
    });
  });
  const tag = uniqueTag();
  const recipeA = `Е2Е Рецепта А ${tag}`;
  const recipeB = `Е2Е Рецепта Б ${tag}`;
  const today = localIsoDate();
  const todayLabel = displayDate(today);

  await onboardViaSettings(page, defaultProfile(`Е2Е План ${tag}`));

  // Рецепта А: 4 порции → 2300 kcal общо → 575 kcal/порция; 10 г протеин/порция.
  await createRecipe(page, {
    name: recipeA,
    servings: "4",
    ingredients: [
      {
        name: "брашно",
        grams: "400",
        kcalPer100: "300",
        proteinPer100: "10",
        carbsPer100: "60",
        fatPer100: "1",
        fiberPer100: "2",
      },
      {
        name: "захар",
        grams: "100",
        kcalPer100: "400",
        proteinPer100: "0",
        carbsPer100: "100",
        fatPer100: "0",
        fiberPer100: "0",
      },
      {
        name: "масло",
        grams: "100",
        kcalPer100: "700",
        proteinPer100: "0",
        carbsPer100: "0",
        fatPer100: "80",
        fiberPer100: "0",
      },
    ],
  });
  // Рецепта Б: 2 порции → 580 kcal общо → 290 kcal/порция.
  await createRecipe(page, {
    name: recipeB,
    servings: "2",
    ingredients: [
      {
        name: "брашно",
        grams: "100",
        kcalPer100: "300",
        proteinPer100: "10",
        carbsPer100: "60",
        fatPer100: "1",
        fiberPer100: "2",
      },
      {
        name: "ябълка",
        grams: "200",
        kcalPer100: "100",
        proteinPer100: "0.5",
        carbsPer100: "15",
        fatPer100: "0.3",
        fiberPer100: "2",
      },
      {
        name: "захар",
        grams: "20",
        kcalPer100: "400",
        proteinPer100: "0",
        carbsPer100: "100",
        fatPer100: "0",
        fiberPer100: "0",
      },
    ],
  });

  await page.getByRole("link", { name: "План", exact: true }).click();
  await expect(page).toHaveURL(/#\/plan$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Седмицата, подготвена предварително" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Седмични сборове", exact: true })).toBeVisible();

  // 1) Рецепта А с 2 порции през формата „Добави елемент“.
  await page.getByRole("button", { name: "Добави елемент", exact: true }).click();
  const addDialog = page.getByRole("dialog", {
    name: "Добави елемент в плана",
    exact: true,
  });
  await expect(addDialog).toBeVisible();
  await addDialog.getByLabel("Тип", { exact: true }).selectOption("recipe");
  await addDialog.getByLabel("Ден", { exact: true }).selectOption(today);
  await selectOptionByText(addDialog.getByLabel("Рецепта", { exact: true }), recipeA);
  await addDialog.getByLabel("Порции", { exact: true }).fill("2");
  await addDialog.getByRole("button", { name: "Добави", exact: true }).click();
  await expect(addDialog).toBeHidden();

  const itemA = page.getByRole("article").filter({ hasText: recipeA });
  await expect(itemA).toBeVisible();
  await expect(itemA.getByText("2 порц.", { exact: true })).toBeVisible();
  await expect(itemA.getByText(/1\s?150 kcal/)).toBeVisible();

  const dayButton = page.getByRole("button", { name: `Избери ${todayLabel}`, exact: true });
  await expect(dayButton).toContainText(/1\s?150\s*\/\s*2\s?120 kcal/);

  // 2) Помощникът предлага рецепта Б спрямо оставащите калории (детерминирано, без AI).
  await expect(
    page.getByRole("heading", { name: `Идеи за ${todayLabel}`, exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Без AI · само сметки", { exact: true })).toBeVisible();
  const suggestionButton = page.getByRole("button", {
    name: `Добави ${recipeB}`,
    exact: true,
  });
  await expect(suggestionButton).toBeVisible();
  await suggestionButton.click();
  const suggestionDialog = page.getByRole("dialog", {
    name: "Добави предложение",
    exact: true,
  });
  await expect(suggestionDialog).toBeVisible();
  await suggestionDialog.getByLabel("Порции", { exact: true }).fill("1");
  await suggestionDialog.getByRole("button", { name: "Добави", exact: true }).click();
  await expect(suggestionDialog).toBeHidden();

  const itemB = page.getByRole("article").filter({ hasText: recipeB });
  await expect(itemB).toBeVisible();
  await expect(itemB.getByText("1 порц.", { exact: true })).toBeVisible();
  await expect(itemB.getByText(/290 kcal/)).toBeVisible();
  await expect(dayButton).toContainText(/1\s?440\s*\/\s*2\s?120 kcal/);
  await expect(page.getByText("Средно 206 kcal на ден", { exact: true })).toBeVisible();
  await expect(
    page.getByText(
      "Няма достатъчно подходящи рецепти: всички, които се побират в остатъка, вече са в плана за деня.",
      { exact: true },
    ),
  ).toBeVisible();

  // 3) Пазаруване: суми според порциите на плана.
  // брашно: A 400×2/4 + Б 100×1/2 = 250 г; захар: 100×0.5 + 20×0.5 = 60 г;
  // масло: 100×0.5 = 50 г; ябълка: 200×0.5 = 100 г.
  const groceryRow = (name: string) =>
    page
      .locator("li")
      .filter({ has: page.getByRole("checkbox", { name: `Закупено: ${name}`, exact: true }) });
  const flourCheckbox = page.getByRole("checkbox", {
    name: "Закупено: брашно",
    exact: true,
  });
  await expect(flourCheckbox).toBeVisible();
  await expect(page.getByText("В грамове (г)", { exact: true })).toBeVisible();
  await expect(groceryRow("брашно").getByText("250 г", { exact: true })).toBeVisible();
  await expect(groceryRow("захар").getByText("60 г", { exact: true })).toBeVisible();
  await expect(groceryRow("масло").getByText("50 г", { exact: true })).toBeVisible();
  await expect(groceryRow("ябълка").getByText("100 г", { exact: true })).toBeVisible();

  // Отмятане на артикул.
  await flourCheckbox.click();
  await expect(flourCheckbox).toBeChecked();
  await expect(page.getByText("Отметнати 1 от 4.", { exact: true })).toBeVisible();

  // Копиране на списъка в клипборда.
  await page.getByRole("button", { name: "Копирай", exact: true }).click();
  await expect(page.getByText("Списъкът е копиран в клипборда.", { exact: true })).toBeVisible();
  const copied = await page.evaluate(
    () => (window as Window & { __e2eCopiedText?: string }).__e2eCopiedText ?? null,
  );
  expect(copied).not.toBeNull();
  const copiedText = copied ?? "";
  expect(copiedText).toContain("[x] брашно — 250 г");
  expect(copiedText).toContain("[ ] захар — 60 г");
  expect(copiedText).toContain("[ ] масло — 50 г");
  expect(copiedText).toContain("[ ] ябълка — 100 г");

  // 4) Persistence на плана, списъка и отметката след презареждане.
  await page.reload();
  await waitForAppReady(page);
  await expect(page.getByRole("heading", { name: "Седмични сборове", exact: true })).toBeVisible();
  await expect(page.getByRole("article").filter({ hasText: recipeA })).toBeVisible();
  await expect(page.getByRole("article").filter({ hasText: recipeB })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Закупено: брашно", exact: true })).toBeChecked();
  await expect(page.getByText("Отметнати 1 от 4.", { exact: true })).toBeVisible();

  expectOnlyLocalRequests(requests);
});

test("резервно копие: JSON и CSV експорт, импорт със замяна и възстановяване", async ({ page }) => {
  test.setTimeout(300_000);
  const tag = uniqueTag();
  const name = `Е2Е Профил ${tag}`;
  const changedName = `Е2Е Променен ${tag}`;
  const quickLabel = `Е2Е Бързо ${tag}`;
  const foodName = `Е2Е Храна ${tag}`;
  const recipeName = `Е2Е Рецепта ${tag}`;
  const today = localIsoDate();
  const todayLabel = displayDate(today);

  await onboardViaSettings(page, defaultProfile(name));

  // Дневник: Quick Add 350 kcal.
  await openDiary(page);
  await quickAdd(page, {
    meal: "Закуска",
    label: quickLabel,
    kcal: "350",
    protein: "20",
    carbs: "30",
    fat: "10",
  });

  // Мярка и вода.
  await page.getByRole("link", { name: "Напредък", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Промените, които се виждат във времето" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Мерки", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Нова мярка", exact: true })).toBeVisible();
  await page.getByLabel("Стойност (см)", { exact: true }).fill("82,5");
  await page.getByRole("button", { name: "Запиши мярката", exact: true }).click();
  await expect(
    page.getByText(`Записана е мярка „Талия“ за ${todayLabel}.`, { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Вода", exact: true }).click();
  await page.getByRole("button", { name: "+250 мл", exact: true }).click();
  await expect(
    page.getByText(`Добавени са 250 мл за ${todayLabel}.`, { exact: true }),
  ).toBeVisible();

  // Собствена храна и рецепта.
  await createOwnFood(page, {
    name: foodName,
    kcal: "200",
    protein: "10",
    carbs: "20",
    fat: "5",
    fiber: "2",
    sugars: "3",
    sodium: "40",
  });
  await createRecipe(page, {
    name: recipeName,
    servings: "4",
    ingredients: [
      {
        name: "брашно",
        grams: "400",
        kcalPer100: "300",
        proteinPer100: "10",
        carbsPer100: "60",
        fatPer100: "1",
        fiberPer100: "2",
      },
    ],
  });

  // План: рецептата с 1 порция → в пазаруването 100 г брашно.
  await page.getByRole("link", { name: "План", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Седмични сборове", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Добави елемент", exact: true }).click();
  const planDialog = page.getByRole("dialog", {
    name: "Добави елемент в плана",
    exact: true,
  });
  await expect(planDialog).toBeVisible();
  await planDialog.getByLabel("Тип", { exact: true }).selectOption("recipe");
  await selectOptionByText(planDialog.getByLabel("Рецепта", { exact: true }), recipeName);
  await planDialog.getByLabel("Порции", { exact: true }).fill("1");
  await planDialog.getByRole("button", { name: "Добави", exact: true }).click();
  await expect(planDialog).toBeHidden();
  await expect(page.getByRole("article").filter({ hasText: recipeName })).toBeVisible();
  await expect(
    page
      .locator("li")
      .filter({ has: page.getByRole("checkbox", { name: "Закупено: брашно", exact: true }) })
      .getByText("100 г", { exact: true }),
  ).toBeVisible();

  // Настройки → Резервно копие.
  await page.getByRole("link", { name: "Настройки", exact: true }).click();
  await expect(page).toHaveURL(/#\/settings$/);
  await page.getByRole("tab", { name: "Резервно копие", exact: true }).click();
  const jsonButton = page.getByRole("button", { name: "Изтегли JSON backup", exact: true });
  await expect(jsonButton).toBeEnabled();
  const [jsonDownload] = await Promise.all([page.waitForEvent("download"), jsonButton.click()]);
  const json = await readDownload(jsonDownload);
  expect(json.name).toBe(`nutrition-backup-${today}.json`);
  await expect(
    page.getByText(`JSON резервното копие е изтеглено като ${json.name}.`, { exact: true }),
  ).toBeVisible();

  const backup = JSON.parse(json.text) as BackupShape;
  expect(backup.format).toBe("personal-nutrition-backup");
  expect(backup.version).toBe(1);
  expect(backup.schemaVersion).toBeGreaterThanOrEqual(2);
  expect(Number.isNaN(Date.parse(backup.exportedAt))).toBe(false);
  expect(backup.data.profile).toHaveLength(1);
  expect(backup.data.profile[0]?.display_name).toBe(name);
  expect(backup.data.goals).toHaveLength(1);
  expect(backup.data.goals[0]?.calories).toBe(2120);
  expect(backup.data.diaryEntries).toHaveLength(1);
  expect(backup.data.diaryEntries[0]?.label).toBe(quickLabel);
  expect(backup.data.diaryEntries[0]?.kcal).toBe(350);
  expect(backup.data.diaryEntries[0]?.protein_g).toBe(20);
  expect(backup.data.weights).toHaveLength(1);
  expect(backup.data.weights[0]?.weight_kg).toBe(65);
  expect(backup.data.measurements).toHaveLength(1);
  expect(backup.data.measurements[0]?.type).toBe("waist");
  expect(backup.data.measurements[0]?.value_cm).toBe(82.5);
  expect(backup.data.waterLogs).toHaveLength(1);
  expect(backup.data.waterLogs[0]?.amount_ml).toBe(250);
  expect(backup.data.userFoods).toHaveLength(1);
  expect(backup.data.userFoods[0]).toMatchObject({
    source: "user",
    name: foodName,
    kcal_100g: 200,
  });
  expect(backup.data.recipes).toHaveLength(1);
  expect(backup.data.recipes[0]?.name).toBe(recipeName);
  expect(backup.data.recipes[0]?.ingredients).toHaveLength(1);
  expect(backup.data.mealPlans).toHaveLength(1);
  expect(backup.data.mealPlans[0]?.items).toHaveLength(1);
  expect(backup.data.groceryItems).toHaveLength(1);
  expect(backup.data.groceryItems[0]).toMatchObject({
    name: "брашно",
    quantity: 100,
    unit: "г",
  });
  expect(json.text).toContain(foodName);
  // Вградената база (USDA/OFF) не се включва в backup-а; включени са само собствени храни.
  expect(backup.data).not.toHaveProperty("foods");
  expect(backup.data.userFoods.every((food) => food.source === "user")).toBe(true);

  // CSV експорти: UTF-8 BOM, CRLF, правилни хедъри и данни.
  const csvCases = [
    {
      kind: "diary",
      fileBase: "diary",
      headers: ["Дата", "Хранене", "Етикет", "kcal"],
      rowParts: [quickLabel, "Закуска", "Бързо добавяне", "350"],
    },
    {
      kind: "foods",
      fileBase: "user-foods",
      headers: ["ID", "Източник", "Име", "kcal/100 г"],
      rowParts: [foodName, "Собствена храна", "200"],
    },
    {
      kind: "measurements",
      fileBase: "measurements",
      headers: ["Дата", "Вид", "Стойност (см)"],
      rowParts: [todayLabel, "Талия", "82.5"],
    },
    {
      kind: "weights",
      fileBase: "weights",
      headers: ["Дата", "Тегло (кг)", "Бележка"],
      rowParts: [todayLabel, "65"],
    },
    {
      kind: "water",
      fileBase: "water",
      headers: ["Дата", "Вода (мл)"],
      rowParts: [todayLabel, "250"],
    },
  ] as const;
  for (const csvCase of csvCases) {
    const csv = await downloadCsv(page, csvCase.kind);
    expect(csv.name).toBe(`${csvCase.fileBase}-${today}.csv`);
    expect(csv.text.charCodeAt(0)).toBe(0xfeff);
    expect(csv.text).toContain("\r\n");
    const [header = "", ...rows] = csv.text.replace(/^\uFEFF/, "").split("\r\n");
    for (const expectedHeader of csvCase.headers) {
      expect(header).toContain(expectedHeader);
    }
    const body = rows.filter((row) => row !== "").join("\n");
    expect(body.length).toBeGreaterThan(0);
    for (const part of csvCase.rowParts) {
      expect(body).toContain(part);
    }
  }

  // Променяме профила и импортираме обратно изтегленото копие.
  await page.getByRole("tab", { name: "Профил и цели", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Твоите числа", exact: true })).toBeVisible();
  const nameInput = page.getByLabel("Псевдоним (по избор)", { exact: true });
  await expect(nameInput).toHaveValue(name);
  await nameInput.fill(changedName);
  await page.getByRole("button", { name: "Запази профила и целите", exact: true }).click();
  await expect(
    page.getByText("Профилът, целите и теглото за днес са запазени.", { exact: true }),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Резервно копие", exact: true }).click();
  const fileInput = page.getByLabel("JSON файл с резервно копие", { exact: true });
  await fileInput.setInputFiles({
    name: json.name,
    mimeType: "application/json",
    buffer: json.buffer,
  });
  await expect(
    page.getByText(`Преглед на резервното копие: ${json.name}`, { exact: true }),
  ).toBeVisible();
  const restoreButton = page.getByRole("button", {
    name: "Възстанови от копието",
    exact: true,
  });
  await expect(restoreButton).toBeDisabled();
  await page
    .getByRole("checkbox", { name: /Разбирам, че текущите данни ще бъдат заменени/ })
    .check();
  await expect(restoreButton).toBeEnabled();
  await restoreButton.click();
  await expect(
    page.getByText(
      /Възстановени: 1 записа в дневника, 1 цели, 1 рецепти, 1 измервания, 1 плана и 1 продукта за пазаруване\./,
    ),
  ).toBeVisible();
  await expect(page.getByText(/Всички текущи потребителски данни бяха заменени\./)).toBeVisible();

  // След презареждане (чист кеш) данните са възстановени.
  await page.reload();
  await waitForAppReady(page);
  await expect(page.getByRole("heading", { name: "Твоите числа", exact: true })).toBeVisible();
  await expect(page.getByLabel("Псевдоним (по избор)", { exact: true })).toHaveValue(name);
  await expect(page.getByLabel("Калорийна цел (kcal)", { exact: true })).toHaveValue("2120");

  await openDiary(page);
  const breakfast = page.getByRole("region", { name: "Хранене: Закуска", exact: true });
  await expect(breakfast.getByText(quickLabel, { exact: true })).toBeVisible();
  await expect(breakfast.getByText("Калории 350 kcal", { exact: true })).toBeVisible();
  await expect(breakfast.getByText("Протеин 20 г", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Напредък", exact: true }).click();
  await page.getByRole("tab", { name: "Мерки", exact: true }).click();
  await expect(page.getByText("82,5 см", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Вода", exact: true }).click();
  await expect(
    page.getByRole("progressbar", {
      name: new RegExp(`Вода за ${escapeRegex(todayLabel)}: 250 от 2\\s?500 мл`),
    }),
  ).toBeVisible();

  await page.getByRole("link", { name: "План", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Седмични сборове", exact: true })).toBeVisible();
  await expect(page.getByRole("article").filter({ hasText: recipeName })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Закупено: брашно", exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Храни", exact: true }).click();
  await page.getByRole("tab", { name: "Собствени храни", exact: true }).click();
  await expect(
    page
      .getByRole("article")
      .filter({ has: page.getByRole("heading", { name: foodName, exact: true }) }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Рецепти", exact: true }).click();
  await expect(
    page
      .getByRole("article")
      .filter({ has: page.getByRole("heading", { name: recipeName, exact: true }) }),
  ).toBeVisible();
});

test("мобилен изглед 360px: навигацията и дневникът работят", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 360, height: 740 });
  await openApp(page);

  const mobileNav = page.getByRole("navigation", {
    name: "Мобилна навигация",
    exact: true,
  });
  await expect(mobileNav).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Основна навигация", exact: true }),
  ).toBeHidden();

  await mobileNav.getByRole("link", { name: "Дневник", exact: true }).click();
  await expect(page).toHaveURL(/#\/diary$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Храненията, подредени" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Калории и макроси", exact: true })).toBeVisible();

  const breakfast = page.getByRole("region", { name: "Хранене: Закуска", exact: true });
  await breakfast.getByRole("button", { name: "Quick Add", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Бързо добавяне", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Етикет", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Отказ", exact: true }).click();
  await expect(dialog).toBeHidden();
});
