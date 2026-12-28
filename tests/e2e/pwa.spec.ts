import { expect, test } from "@playwright/test";
import { APP_PATH, waitForAppReady } from "./helpers";

/**
 * PWA/offline проверките имат смисъл само срещу production/preview сборка със
 * service worker. Playwright конфигурацията по подразбиране пуска `pnpm dev`,
 * където service worker няма — затова тези тестове се пропускат, докато някой
 * не пусне preview сървър и не зададе PWA_PREVIEW=1 (по избор и PWA_PREVIEW_URL).
 *
 * Пример за бъдещ preview режим:
 *   pnpm build && pnpm preview --host 127.0.0.1 --port 4173
 *   PWA_PREVIEW=1 PWA_PREVIEW_URL=http://127.0.0.1:4173/personal-nutrition-pwa/ pnpm test:e2e
 */
const previewEnabled = Boolean(process.env.PWA_PREVIEW);
const previewUrl = process.env.PWA_PREVIEW_URL ?? APP_PATH;

test("зарежда се офлайн след първоначално зареждане и пази локалните данни", async ({
  page,
  context,
}) => {
  test.skip(
    !previewEnabled,
    "PWA/offline тестовете изискват production/preview сборка със service worker (задай PWA_PREVIEW=1).",
  );
  test.setTimeout(180_000);

  await page.goto(previewUrl);
  await waitForAppReady(page);

  // Manifest и service worker съществуват.
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(manifestHref).toBeTruthy();
  const manifestResponse = await page.request.get(
    new URL(manifestHref ?? "", page.url()).toString(),
  );
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    lang?: string;
    display?: string;
    start_url?: string;
  };
  expect(manifest.lang).toBe("bg");
  expect(manifest.display).toBe("standalone");

  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Едно онлайн презареждане, за да поеме страницата под контрола на service worker-а.
  await page.reload();
  await waitForAppReady(page);
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);

  await context.setOffline(true);
  try {
    await page.reload();
    await waitForAppReady(page);
    await expect(
      page.getByRole("heading", { level: 1, name: /Яснота за всеки ден/i }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Дневник", exact: true }).click();
    await expect(page).toHaveURL(/#\/diary$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Храненията, подредени" }),
    ).toBeVisible();

    // Търсенето в локалния seed каталог работи офлайн.
    await page.getByRole("link", { name: "Храни", exact: true }).click();
    await page.getByRole("searchbox", { name: "Търсене", exact: true }).fill("ябълка");
    await expect(page.getByRole("article").filter({ hasText: "Apples" }).first()).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});
