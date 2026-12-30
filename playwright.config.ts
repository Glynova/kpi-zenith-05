import fs from "node:fs";
import { defineConfig } from "@playwright/test";

const PREINSTALLED_SHELL =
  "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell";

const RECORD_VIDEO = process.env.PW_RECORD_VIDEO === "1";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 180_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [["list"], ["html", { open: "never" }]],
  outputDir: "test-results/playwright-qa",
  use: {
    baseURL: process.env.PW_BASE_URL || "http://127.0.0.1:3000",
    colorScheme: "light",
    ...(fs.existsSync(PREINSTALLED_SHELL)
      ? { launchOptions: { executablePath: PREINSTALLED_SHELL } }
      : {}),
    video: RECORD_VIDEO ? { mode: "on", size: { width: 1280, height: 720 } } : "off",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: "desktop",
      use: {
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: 1,
      },
    },
    {
      name: "mobile",
      use: {
        viewport: { width: 360, height: 640 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
      },
    },
  ],
});
