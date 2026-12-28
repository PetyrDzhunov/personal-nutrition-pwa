import { type Download, expect, type Locator, type Page } from "@playwright/test";

/**
 * Общи помощници за E2E тестовете.
 *
 * Всичко тук работи само през реалния UI (роли, етикети, бутони) и чака
 * диагностичните `data-*` статуси на приложението, вместо да пипа директно
 * базата. Така тестовете хващат проблеми в реалния потребителски поток.
 */

/** Пътят на приложението под Vite base. */
export const APP_PATH = "/personal-nutrition-pwa/";

/** Seed-ът е 21 611 храни и при първо стартиране може да отнеме време. */
export const READY_TIMEOUT_MS = 120_000;

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

/** Уникален суфикс за синтетични имена, за да не си пречат повторени/паралелни тестове. */
export function uniqueTag(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Локална дата във формат YYYY-MM-DD (същия часови пояс като браузъра). */
export function localIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** YYYY-MM-DD → ДД.ММ.ГГГГ (форматът на интерфейса). */
export function displayDate(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

/**
 * Изчаква SQLite WASM да е готов и вграденият seed да е зареден (imported) или
 * вече да е бил зареден (skipped). При грешка спира веднага с диагностика.
 */
export async function waitForAppReady(
  page: Page,
  timeoutMs: number = READY_TIMEOUT_MS,
): Promise<void> {
  await page.waitForFunction(
    () => {
      const dataset = document.documentElement.dataset;
      if (dataset.databaseStatus === "error" || dataset.databaseStatus === "blocked") {
        throw new Error(
          `Локалната база не стартира (${dataset.databaseStatus}): ${dataset.databaseError ?? "няма детайли"}`,
        );
      }
      if (dataset.seedStatus === "error") {
        throw new Error(`Seed данните не се заредиха: ${dataset.seedError ?? "няма детайли"}`);
      }
      return (
        dataset.databaseStatus === "ready" &&
        (dataset.seedStatus === "imported" || dataset.seedStatus === "skipped")
      );
    },
    undefined,
    { timeout: timeoutMs, polling: 200 },
  );
}

export async function openApp(page: Page): Promise<void> {
  await page.goto(APP_PATH);
  await waitForAppReady(page);
}

/** Събира всички заявки на страницата, за да се провери, че няма външни. */
export function watchRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => {
    urls.push(request.url());
  });
  return urls;
}

/** Пада с ясно съобщение, ако има заявка към чужд хост (различен от dev сървъра). */
export function expectOnlyLocalRequests(urls: readonly string[]): void {
  const external = urls.filter((raw) => {
    if (raw.startsWith("data:") || raw.startsWith("blob:")) {
      return false;
    }
    try {
      const url = new URL(raw);
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        return false;
      }
      return !LOCAL_HOSTS.has(url.hostname);
    } catch {
      return true;
    }
  });
  expect(external, `Открити външни заявки: ${external.join(", ")}`).toEqual([]);
}

export type ProfileSetup = {
  name: string;
  sex: "female" | "male";
  age: string;
  heightCm: string;
  weightKg: string;
  weightLabel: "Начално тегло (кг)" | "Текущо тегло (кг)";
  goalType: "lose" | "maintain" | "gain";
  activityLevel: "sedentary" | "light" | "moderate" | "active" | "very_active";
  targetWeightKg: string;
  waterGoalMl: string;
  expectedCalories: string;
};

/**
 * Жена, 30 г., 165 см, 65 кг, умерена активност, поддържане.
 * Mifflin–St Jeor: BMR 1370.25; TDEE ×1.55 = 2123.89; закръглена цел 2120 kcal.
 */
export function defaultProfile(
  name: string,
  weightLabel: ProfileSetup["weightLabel"] = "Текущо тегло (кг)",
): ProfileSetup {
  return {
    name,
    sex: "female",
    age: "30",
    heightCm: "165",
    weightKg: "65",
    weightLabel,
    goalType: "maintain",
    activityLevel: "moderate",
    targetWeightKg: "60",
    waterGoalMl: "2500",
    expectedCalories: "2120",
  };
}

/** Попълва ProfileForm (в диалога за онбординг или в Настройки → Профил и цели). */
export async function fillProfileForm(scope: Page | Locator, setup: ProfileSetup): Promise<void> {
  await scope.getByLabel("Псевдоним (по избор)", { exact: true }).fill(setup.name);
  await scope.getByLabel("Пол (за формулата)", { exact: true }).selectOption(setup.sex);
  await scope.getByLabel("Възраст (години)", { exact: true }).fill(setup.age);
  await scope.getByLabel("Ръст (см)", { exact: true }).fill(setup.heightCm);
  await scope.getByLabel(setup.weightLabel, { exact: true }).fill(setup.weightKg);
  await scope.getByLabel("Цел", { exact: true }).selectOption(setup.goalType);
  await scope.getByLabel("Ниво на активност", { exact: true }).selectOption(setup.activityLevel);
  await scope.getByLabel("Целево тегло (кг, по избор)", { exact: true }).fill(setup.targetWeightKg);
  await scope.getByLabel("Дневна цел за вода (мл)", { exact: true }).fill(setup.waterGoalMl);
  // Автоматичната препоръка се появява след като пол, възраст, ръст, тегло, цел и активност са попълнени.
  await expect(scope.getByLabel("Калорийна цел (kcal)", { exact: true })).toHaveValue(
    setup.expectedCalories,
  );
}

/** Онбординг през /#/settings → „Профил и цели“ (по-бърз от диалога в началния екран). */
export async function onboardViaSettings(page: Page, setup: ProfileSetup): Promise<void> {
  await openApp(page);
  await page.getByRole("link", { name: "Настройки", exact: true }).click();
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.getByRole("heading", { name: "Твоите числа", exact: true })).toBeVisible();
  await fillProfileForm(page, setup);
  await page.getByRole("button", { name: "Запази профила и целите", exact: true }).click();
  await expect(
    page.getByText("Профилът, целите и теглото за днес са запазени.", { exact: true }),
  ).toBeVisible();
}

/** Отваря /#/diary през навигацията и изчаква да се зареди. */
export async function openDiary(page: Page): Promise<void> {
  await page.getByRole("link", { name: "Дневник", exact: true }).click();
  await expect(page).toHaveURL(/#\/diary$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Храненията, подредени" }),
  ).toBeVisible();
}

export type QuickAddInput = {
  meal: string;
  label: string;
  kcal: string;
  protein?: string;
  carbs?: string;
  fat?: string;
};

/** Quick Add в избраното хранене (отваря се от бутона в картата на храненето). */
export async function quickAdd(page: Page, input: QuickAddInput): Promise<void> {
  const meal = page.getByRole("region", { name: `Хранене: ${input.meal}`, exact: true });
  await meal.getByRole("button", { name: "Quick Add", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Бързо добавяне", exact: true });
  await expect(dialog).toBeVisible();
  // Диалогът е монтиран постоянно и нулира полетата в useEffect при отваряне.
  await page.waitForTimeout(100);
  const label = dialog.getByLabel("Етикет", { exact: true });
  // Диалогът нулира полетата в useEffect при отваряне; изчакваме това да е станало.
  await expect(label).toHaveValue("Бързо добавяне");
  await label.fill(input.label);
  await dialog.getByLabel("Калории (kcal)", { exact: true }).fill(input.kcal);
  if (input.protein !== undefined) {
    await dialog.getByLabel("Протеин (г)", { exact: true }).fill(input.protein);
  }
  if (input.carbs !== undefined) {
    await dialog.getByLabel("Въглехидрати (г)", { exact: true }).fill(input.carbs);
  }
  if (input.fat !== undefined) {
    await dialog.getByLabel("Мазнини (г)", { exact: true }).fill(input.fat);
  }
  await dialog.getByRole("button", { name: "Добави в дневника", exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** Избира option по видим текст (Playwright selectOption не приема regex за label). */
export async function selectOptionByText(select: Locator, text: string): Promise<void> {
  const value = await select
    .locator("option")
    .filter({ hasText: text })
    .first()
    .getAttribute("value");
  if (value === null) {
    throw new Error(`Няма опция с текст „${text}“.`);
  }
  await select.selectOption(value);
}

export type OwnFoodInput = {
  name: string;
  kcal: string;
  protein?: string;
  carbs?: string;
  fat?: string;
  fiber?: string;
  sugars?: string;
  sodium?: string;
  brand?: string;
  barcode?: string;
};

/** Създава собствена храна през /#/foods → Собствени храни → Нова храна (без порции). */
export async function createOwnFood(page: Page, input: OwnFoodInput): Promise<void> {
  await page.getByRole("link", { name: "Храни", exact: true }).click();
  await expect(page).toHaveURL(/#\/foods$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "От етикета до дневника" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Собствени храни", exact: true }).click();
  await page.getByRole("button", { name: "Нова храна", exact: true }).first().click();

  const dialog = page.getByRole("dialog", { name: "Нова храна", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Име *", { exact: true }).fill(input.name);
  if (input.brand !== undefined) {
    await dialog.getByLabel("Марка", { exact: true }).fill(input.brand);
  }
  if (input.barcode !== undefined) {
    await dialog.getByLabel("Баркод", { exact: true }).fill(input.barcode);
  }
  await dialog.getByLabel("Калории за 100 г (kcal) *", { exact: true }).fill(input.kcal);
  if (input.protein !== undefined) {
    await dialog.getByLabel("Протеин (г)", { exact: true }).fill(input.protein);
  }
  if (input.carbs !== undefined) {
    await dialog.getByLabel("Въглехидрати (г)", { exact: true }).fill(input.carbs);
  }
  if (input.fat !== undefined) {
    await dialog.getByLabel("Мазнини (г)", { exact: true }).fill(input.fat);
  }
  if (input.fiber !== undefined) {
    await dialog.getByLabel("Фибри (г)", { exact: true }).fill(input.fiber);
  }
  if (input.sugars !== undefined) {
    await dialog.getByLabel("Захари (г)", { exact: true }).fill(input.sugars);
  }
  if (input.sodium !== undefined) {
    await dialog.getByLabel("Натрий (мг)", { exact: true }).fill(input.sodium);
  }
  await dialog.getByRole("button", { name: "Създай храна", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText(`Храната „${input.name}“ е добавена в собствените храни.`, {
      exact: true,
    }),
  ).toBeVisible();
}

export type RecipeIngredientInput = {
  name: string;
  grams: string;
  kcalPer100: string;
  proteinPer100: string;
  carbsPer100: string;
  fatPer100: string;
  fiberPer100: string;
};

export type RecipeInput = {
  name: string;
  servings: string;
  ingredients: RecipeIngredientInput[];
};

/**
 * Създава рецепта през /#/foods → Рецепти → Нова рецепта с ръчно въведени
 * съставки. Ръчният режим не зависи от seed каталога и дава контролирани
 * стойности за изчисленията.
 */
export async function createRecipe(page: Page, input: RecipeInput): Promise<void> {
  await page.getByRole("link", { name: "Храни", exact: true }).click();
  await expect(page).toHaveURL(/#\/foods$/);
  await page.getByRole("tab", { name: "Рецепти", exact: true }).click();
  await page.getByRole("button", { name: "Нова рецепта", exact: true }).first().click();

  const dialog = page.getByRole("dialog", { name: "Нова рецепта", exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Име на рецептата *", { exact: true }).fill(input.name);
  await dialog.getByLabel("Брой порции *", { exact: true }).fill(input.servings);

  for (const [index, ingredient] of input.ingredients.entries()) {
    if (index > 0) {
      await dialog.getByRole("button", { name: "Добави съставка", exact: true }).click();
    }
    await dialog.getByRole("button", { name: "Ръчно въвеждане", exact: true }).nth(index).click();
    await dialog.getByLabel(`Име на съставка ${index + 1}`, { exact: true }).fill(ingredient.name);
    await dialog.getByLabel("Грамове", { exact: true }).nth(index).fill(ingredient.grams);
    await dialog
      .getByLabel("kcal / 100 г *", { exact: true })
      .nth(index)
      .fill(ingredient.kcalPer100);
    await dialog
      .getByLabel("Протеин / 100 г", { exact: true })
      .nth(index)
      .fill(ingredient.proteinPer100);
    await dialog
      .getByLabel("Въгл. / 100 г", { exact: true })
      .nth(index)
      .fill(ingredient.carbsPer100);
    await dialog
      .getByLabel("Мазнини / 100 г", { exact: true })
      .nth(index)
      .fill(ingredient.fatPer100);
    await dialog
      .getByLabel("Фибри / 100 г", { exact: true })
      .nth(index)
      .fill(ingredient.fiberPer100);
  }

  // Обобщението се появява само когато всички редове са валидни.
  await expect(
    dialog.getByText(new RegExp(`За 1 порция \\(от ${escapeRegex(input.servings)}\\)`)),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Създай рецепта", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText(`Рецептата „${input.name}“ е създадена.`, { exact: true }),
  ).toBeVisible();
}

/** Добавя храна от диалога на дневника (по търсене на име) с количество в грамове. */
export async function addFoodToDiary(
  page: Page,
  mealName: string,
  foodName: string,
  grams: string,
): Promise<void> {
  const meal = page.getByRole("region", { name: `Хранене: ${mealName}`, exact: true });
  await meal.getByRole("button", { name: "Добави храна", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Добавяне към дневника", exact: true });
  await expect(dialog).toBeVisible();
  // Диалогът е монтиран постоянно и нулира търсенето в useEffect при отваряне.
  await page.waitForTimeout(100);
  const search = dialog.getByLabel("Търсене на храна", { exact: true });
  await expect(search).toHaveValue("");
  await search.fill(foodName);
  await dialog
    .getByRole("button", { name: new RegExp(escapeRegex(foodName)) })
    .first()
    .click();
  const gramsInput = dialog.getByLabel("Количество (г)", { exact: true });
  await expect(gramsInput).toBeVisible();
  await gramsInput.fill(grams);
  await dialog.getByRole("button", { name: "Добави в дневника", exact: true }).click();
  await expect(dialog).toBeHidden();
}

export type DownloadedFile = {
  name: string;
  buffer: Buffer;
  text: string;
};

/** Прочита изтегления файл (JSON/CSV) в паметта. */
export async function readDownload(download: Download): Promise<DownloadedFile> {
  const name = download.suggestedFilename();
  const stream = await download.createReadStream();
  if (!stream) {
    throw new Error(`Изтеглянето „${name}“ няма съдържание.`);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const buffer = Buffer.concat(chunks);
  return { name, buffer, text: buffer.toString("utf8") };
}
