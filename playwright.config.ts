import fs from "node:fs";
import { defineConfig } from "@playwright/test";

const PREINSTALLED_SHELL =
  "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 300_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [["list"]],
  outputDir: "test-results/playwright-demo",
  use: {
    baseURL: "http://127.0.0.1:3000",
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    colorScheme: "light",
    ...(fs.existsSync(PREINSTALLED_SHELL)
      ? { launchOptions: { executablePath: PREINSTALLED_SHELL } }
      : {}),
    video: {
      mode: "on",
      size: { width: 1280, height: 720 },
    },
    screenshot: "only-on-failure",
    trace: "off",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
});
