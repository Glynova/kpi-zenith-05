import type { Locator, Page } from "@playwright/test";
import {
  DEMO_BUSINESS_ID,
  DEMO_STORAGE_KEYS,
  createDemoFinanceSettings,
  createDemoOwnerAuth,
  createDemoShop,
} from "./demo-seed";

export type DemoErrorTracker = {
  pageErrors: string[];
  consoleErrors: string[];
};

const IGNORED_ERROR_PATTERNS = [
  /WebSocket/i,
  /vite.*hmr/i,
  /Failed to load resource: net::ERR_CONNECTION_REFUSED/i,
  // Synthetic mismatch when Playwright overrides hasConfiguredSupabaseEnv() on /auth or /auth/staff
  // after SSR rendered the configured branch.
  /Hydration failed[\s\S]*(auth_\/staff|\/auth")/i,
  /Hydration failed because the server rendered HTML/i,
];

export function installPageErrorTracker(page: Page): DemoErrorTracker {
  const tracker: DemoErrorTracker = {
    pageErrors: [],
    consoleErrors: [],
  };

  page.on("pageerror", (error) => {
    const msg = error.message || String(error);
    if (IGNORED_ERROR_PATTERNS.some((re) => re.test(msg))) return;
    tracker.pageErrors.push(msg);
  });

  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (IGNORED_ERROR_PATTERNS.some((re) => re.test(text))) return;
    tracker.consoleErrors.push(text);
  });

  return tracker;
}

/**
 * Forces the app into pure local preview mode strictly inside this Playwright
 * browser context by overriding client-side env detection and blocking outbound
 * Supabase network calls. No application source files are modified.
 */
export async function enableLocalPreviewMode(
  target: import("@playwright/test").BrowserContext | Page,
): Promise<void> {
  const previewEnvModule = `
const PLACEHOLDER_MARKERS = ["your-project-id", "your_project_id", "placeholder", "changeme", "replace_me", "example.invalid"];
export function isConfiguredEnvValue(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return !PLACEHOLDER_MARKERS.some((marker) => lower.includes(marker));
}
export function readConfiguredEnv(value) {
  return isConfiguredEnvValue(value) ? value.trim() : null;
}
export function readServerEnv(_name) {
  return null;
}
export function readPublicConfig(value, fallback) {
  return readConfiguredEnv(value) ?? fallback;
}
export function readServerSupabaseEnv() {
  return { url: null, publishableKey: null, serviceRoleKey: null };
}
export function hasConfiguredSupabaseEnv() {
  return false;
}
export function classifySupabaseServiceRoleKey() {
  return "missing";
}
export const EXPECTED_SUPABASE_PROJECT_ID = "pjbnnblwmwnijfhgqyeq";
export function extractSupabaseProjectId(rawUrl) {
  const clean = readConfiguredEnv(rawUrl);
  if (!clean) return null;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const match = parsed.hostname.toLowerCase().match(/^([a-z0-9-]+)\\.supabase\\.co$/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}
export function readConfiguredSupabaseOrigin() {
  return null;
}
export function getSupabaseProjectCheck() {
  return {
    configured: false,
    origin: null,
    projectId: null,
    expectedProjectId: EXPECTED_SUPABASE_PROJECT_ID,
    matchesExpected: false,
    mismatch: false,
  };
}
`.trim();

  await target.route("**/src/lib/env.ts*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/javascript; charset=utf-8",
      body: previewEnvModule,
      headers: { "cache-control": "no-store" },
    });
  });

  // Safety guard: prevent any accidental network requests to a live Supabase project.
  await target.route("**/*.supabase.co/**", (route) => route.abort("blockedbyclient"));
}

export async function pause(page: Page, ms = 1200): Promise<void> {
  await page.waitForTimeout(ms);
}

export async function waitForAppIdle(page: Page): Promise<void> {
  await page.waitForLoadState("domcontentloaded");
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(350);
}

/**
 * Navigates between routes inside the already-loaded SPA using TanStack Router's
 * history listener so transitions stay instantaneous with no full-page spinner flash.
 */
export async function navigateInApp(page: Page, targetPath: string): Promise<void> {
  const link = page.locator(`a[href="${targetPath}"]`).first();
  if ((await link.count()) > 0 && (await link.isVisible().catch(() => false))) {
    await link.click();
  } else {
    await page.evaluate((nextPath) => {
      window.history.pushState({}, "", nextPath);
      window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
    }, targetPath);
  }
  await page.waitForURL((url) => url.pathname === targetPath, { timeout: 12_000 }).catch(() => {});
  await page.waitForTimeout(450);
}

export async function smoothScrollTo(page: Page, targetY: number, steps = 10): Promise<void> {
  await page.evaluate(
    async ({ y, stepCount }) => {
      const startY = window.scrollY;
      const clampedY = Math.max(
        0,
        Math.min(y, Math.max(0, document.documentElement.scrollHeight - window.innerHeight)),
      );
      const distance = clampedY - startY;
      if (Math.abs(distance) < 4) return;
      for (let i = 1; i <= stepCount; i++) {
        const progress = i / stepCount;
        const eased = 1 - Math.pow(1 - progress, 3);
        window.scrollTo(0, startY + distance * eased);
        await new Promise((r) => setTimeout(r, 45));
      }
    },
    { y: targetY, stepCount: steps },
  );
}

export async function gentleSweepDown(
  page: Page,
  stops: number[] = [520, 1080],
  holdMs = 950,
): Promise<void> {
  for (const y of stops) {
    await smoothScrollTo(page, y, 12);
    await pause(page, holdMs);
  }
  await smoothScrollTo(page, 0, 10);
  await pause(page, 450);
}

export async function hoverAndClick(page: Page, locator: Locator, pauseMs = 450): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  await locator.hover({ force: false }).catch(() => {});
  await pause(page, pauseMs);
  await locator.click();
}

export async function seedDemoWorkspace(page: Page): Promise<void> {
  const shop = createDemoShop();
  const auth = createDemoOwnerAuth();
  const finance = createDemoFinanceSettings();

  await page.evaluate(
    ({ keys, shopData, authData, financeData }) => {
      window.localStorage.setItem(keys.theme, "light");
      window.localStorage.setItem(keys.shop, JSON.stringify(shopData));
      window.localStorage.setItem(keys.auth, JSON.stringify(authData));
      window.localStorage.setItem(keys.finance, JSON.stringify(financeData));
      window.localStorage.removeItem(keys.activeCashier);
      window.dispatchEvent(new CustomEvent("daraven:preview-auth-changed"));
      window.dispatchEvent(new CustomEvent("daraven:preview-shop-changed"));
    },
    {
      keys: DEMO_STORAGE_KEYS,
      shopData: shop,
      authData: auth,
      financeData: finance,
    },
  );
}

export async function restoreOwnerPreviewSession(page: Page): Promise<void> {
  const auth = createDemoOwnerAuth();
  await page.evaluate(
    ({ authKey, cashierKey, authData }) => {
      window.localStorage.setItem(authKey, JSON.stringify(authData));
      window.localStorage.removeItem(cashierKey);
      window.dispatchEvent(new CustomEvent("daraven:preview-auth-changed"));
    },
    {
      authKey: DEMO_STORAGE_KEYS.auth,
      cashierKey: DEMO_STORAGE_KEYS.activeCashier,
      authData: auth,
    },
  );
}

export async function signOutPreviewSession(page: Page): Promise<void> {
  await page.evaluate(
    ({ authKey, businessId }) => {
      const signedOut = {
        signedIn: false,
        userId: "",
        email: "",
        name: "",
        onboardingCompleted: true,
        tourCompleted: true,
      };
      window.localStorage.setItem(authKey, JSON.stringify(signedOut));
      window.localStorage.removeItem(`daraven-active-pos-cashier:${businessId}`);
      window.dispatchEvent(new CustomEvent("daraven:preview-auth-changed"));
    },
    {
      authKey: DEMO_STORAGE_KEYS.auth,
      businessId: DEMO_BUSINESS_ID,
    },
  );
}

export async function clearDemoOverlays(page: Page): Promise<void> {
  // Dismiss any floating tour/cookie banner if present so video stays crisp.
  const dismissSelectors = [
    page.getByRole("button", { name: /^skip tour$/i }),
    page.getByRole("button", { name: /^got it$/i }),
    page.getByRole("button", { name: /^accept$/i }),
  ];
  for (const loc of dismissSelectors) {
    if (
      (await loc.count()) > 0 &&
      (await loc
        .first()
        .isVisible()
        .catch(() => false))
    ) {
      await loc
        .first()
        .click()
        .catch(() => {});
      await pause(page, 250);
    }
  }
}
