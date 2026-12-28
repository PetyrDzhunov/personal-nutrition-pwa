import { defineConfig, devices } from "@playwright/test";

const port = 4173;
const origin = `http://127.0.0.1:${port}`;
const basePath = "/personal-nutrition-pwa/";
const previewMode = Boolean(process.env.PWA_PREVIEW);

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  use: {
    baseURL: origin,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: previewMode
      ? `pnpm preview --host 127.0.0.1 --port ${port}`
      : `pnpm dev --host 127.0.0.1 --port ${port}`,
    url: `${origin}${basePath}`,
    reuseExistingServer: previewMode ? false : !process.env.CI,
    timeout: 120_000,
  },
});
