import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { enableLocalPreviewMode, installPageErrorTracker, seedDemoWorkspace } from "./demo-helpers";

const ALL_ROUTES = [
  "/",
  "/solutions/pos",
  "/global-tax-compliance",
  "/inventory-accounting",
  "/dropshipping-suppliers",
  "/pricing",
  "/auth?mode=signup",
  "/auth/staff",
  "/setup",
  "/tour",
  "/dashboard",
  "/cashier-home",
  "/search",
  "/notifications",
  "/stock",
  "/inventory",
  "/categories",
  "/variants",
  "/units",
  "/bulk-edit",
  "/barcode-generator",
  "/print-labels",
  "/recipes",
  "/batches",
  "/serials",
  "/stock-counts",
  "/transfers",
  "/wastage",
  "/restock",
  "/suppliers",
  "/purchase-orders",
  "/supplier-returns",
  "/costing-calculator",
  "/customers",
  "/customer-statement",
  "/loyalty",
  "/gift-cards",
  "/promos",
  "/tables",
  "/employees",
  "/time-clock",
  "/attendance",
  "/payroll",
  "/open-day",
  "/pos",
  "/offline-queue",
  "/cash-drawer",
  "/sales",
  "/daily-close",
  "/money",
  "/cash-flow",
  "/invoices",
  "/receivables",
  "/payables",
  "/expenses",
  "/tax",
  "/gmail",
  "/analytics",
  "/reports",
  "/audit-logs",
  "/backup",
  "/billing",
  "/settings",
  "/settings/store-tax",
  "/text-size",
  "/help",
];

test("fast mobile 360x640 overflow & error audit", async ({ browser }) => {
  test.setTimeout(180_000);
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    isMobile: true,
    hasTouch: true,
    colorScheme: "light",
    serviceWorkers: "block",
    recordVideo: undefined,
  });
  await enableLocalPreviewMode(context);
  const page = await context.newPage();
  const errors = installPageErrorTracker(page);
  const issues: Array<{ route: string; kind: string; detail: string }> = [];
  let current = "/";

  page.on("response", (res) => {
    if (res.status() >= 400 && !res.url().includes("/demo-videos/daraven-tutorial-")) {
      issues.push({ route: current, kind: `http_${res.status()}`, detail: res.url() });
    }
  });
  page.on("console", (msg) => {
    if (msg.type() === "error" && !/WebSocket|Hydration|404/i.test(msg.text())) {
      issues.push({ route: current, kind: "console", detail: msg.text().slice(0, 180) });
    }
  });

  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(700);
  await seedDemoWorkspace(page);
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(700);

  for (const route of ALL_ROUTES) {
    current = route;
    await page.keyboard.press("Escape").catch(() => {});
    await page.evaluate((nextPath) => {
      window.history.pushState({}, "", nextPath);
      window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
    }, route);
    await page.waitForTimeout(420);
    const check = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
      len: (document.body.innerText || "").trim().length,
    }));
    if (check.sw > check.iw + 2) {
      issues.push({ route, kind: "overflow", detail: `scrollWidth=${check.sw} > ${check.iw}` });
    }
    if (check.len < 20) {
      issues.push({ route, kind: "blank", detail: `len=${check.len}` });
    }
  }

  await context.close();
  fs.writeFileSync(
    path.resolve("test-results/mobile-audit-fast.json"),
    JSON.stringify({ total: issues.length, pageErrors: errors.pageErrors, issues }, null, 2),
  );
  console.log(`MOBILE_FAST: pageErrors=${errors.pageErrors.length}, issues=${issues.length}`);
  if (issues.length > 0) console.log(JSON.stringify(issues, null, 2));
  expect(errors.pageErrors).toEqual([]);
});
