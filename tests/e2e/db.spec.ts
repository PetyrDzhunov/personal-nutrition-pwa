import { expect, test } from "@playwright/test";

test("initializes SQLite WASM, persists a row across reload, and supports export/import", async ({
  page,
}) => {
  await page.goto("/personal-nutrition-pwa/");
  await page.waitForFunction(() => Boolean(window.__nutritionDebug));

  const info = await page.evaluate(() => window.__nutritionDebug?.initializeDatabase());
  expect(info?.schemaVersion).toBeGreaterThanOrEqual(1);
  expect(info?.sqliteVersion).toMatch(/^3\./);

  await page.evaluate(() =>
    window.__nutritionDebug?.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [
      "__e2e_probe__",
      "persisted",
    ]),
  );
  const firstRead = await page.evaluate(() =>
    window.__nutritionDebug?.query("SELECT value FROM settings WHERE key = ?", ["__e2e_probe__"]),
  );
  expect(firstRead).toEqual([{ value: "persisted" }]);

  const exported = await page.evaluate(async () => {
    const bytes = await window.__nutritionDebug?.exportDatabase();
    return bytes ? Array.from(bytes) : null;
  });
  expect(exported).not.toBeNull();
  expect(exported?.length).toBeGreaterThan(100);

  await page.reload();
  await page.waitForFunction(() => Boolean(window.__nutritionDebug));
  await page.evaluate(() => window.__nutritionDebug?.initializeDatabase());
  const afterReload = await page.evaluate(() =>
    window.__nutritionDebug?.query("SELECT value FROM settings WHERE key = ?", ["__e2e_probe__"]),
  );
  expect(afterReload).toEqual([{ value: "persisted" }]);

  await page.evaluate(async (bytes) => {
    await window.__nutritionDebug?.importDatabase(new Uint8Array(bytes ?? []));
  }, exported);
  const afterImport = await page.evaluate(() =>
    window.__nutritionDebug?.query("SELECT value FROM settings WHERE key = ?", ["__e2e_probe__"]),
  );
  expect(afterImport).toEqual([{ value: "persisted" }]);

  await page.evaluate(() =>
    window.__nutritionDebug?.execute("DELETE FROM settings WHERE key = ?", ["__e2e_probe__"]),
  );
});
