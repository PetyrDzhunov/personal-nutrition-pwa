import { expect, test } from "@playwright/test";

test("opens the shell and navigates between primary sections", async ({ page }) => {
  await page.goto("/personal-nutrition-pwa/");

  await expect(page.getByRole("heading", { level: 1, name: /Яснота за всеки ден/i })).toBeVisible();

  await page.getByRole("link", { name: "Дневник", exact: true }).click();
  await expect(page).toHaveURL(/#\/diary$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Храненията, подредени" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Храни", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "От етикета до дневника" }),
  ).toBeVisible();
});
