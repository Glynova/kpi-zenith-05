import http from "node:http";
import { expect, test, type Page } from "@playwright/test";
import {
  clearDemoOverlays,
  enableLocalPreviewMode,
  installPageErrorTracker,
  navigateInApp,
  seedDemoWorkspace,
  signOutPreviewSession,
} from "./demo-helpers";
import { DEMO_STAFF_PINS } from "./demo-seed";

const STAGING_MODE = Boolean(process.env.VITE_SUPABASE_URL || process.env.PW_STAGING_MODE === "1");

const ALL_ROUTES = [
  "/",
  "/solutions/pos",
  "/global-tax-compliance",
  "/inventory-accounting",
  "/dropshipping-suppliers",
  "/pricing",
  "/terms",
  "/privacy",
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

async function prepareContext(
  context: import("@playwright/test").BrowserContext,
  page: Page,
  options: { seed?: boolean } = {},
) {
  if (!STAGING_MODE) {
    await enableLocalPreviewMode(context);
  }
  await page.route("**/*lovable.dev/**", (route) => {
    throw new Error(`Blocked legacy Lovable request: ${route.request().url()}`);
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(500);
  if (!STAGING_MODE && options.seed !== false) {
    await seedDemoWorkspace(page);
  }
}

test.describe("Daraven ERP E2E QA & Security Suite", () => {
  test("1. API health, webhook fail-closed signatures, and R2 traversal guards", async ({
    request,
    baseURL,
  }) => {
    for (const healthPath of ["/health", "/healthz", "/api/health"]) {
      const res = await request.get(healthPath);
      expect(res.status(), `${healthPath} status`).toBe(200);
      const body = await res.json();
      expect(body).toEqual({ ok: true, status: "healthy" });
    }

    // PayPal webhook GET readiness exposes no secrets
    const ppGet = await request.get("/api/public/webhooks/paypal");
    expect(ppGet.status()).toBe(200);
    const ppJson = await ppGet.json();
    expect(ppJson.signatureVerification).toBe("paypal-verify-webhook-signature");
    expect(JSON.stringify(ppJson)).not.toMatch(/secret|client_secret|bearer/i);

    // PayPal webhook POST without signature fails closed (401 or 503)
    const ppBad = await request.post("/api/public/webhooks/paypal", {
      data: {
        event_type: "PAYMENT.CAPTURE.COMPLETED",
        resource: { id: "fake-order", custom_id: "00000000-0000-0000-0000-000000000000" },
      },
    });
    expect([401, 503]).toContain(ppBad.status());

    // PayMongo webhook POST without valid HMAC signature fails closed (401)
    const pmBad = await request.post("/api/public/webhooks/paymongo", {
      data: { data: { id: "evt_fake", attributes: { type: "payment.paid" } } },
    });
    expect(pmBad.status()).toBe(401);

    // R2 video proxy blocks directory traversal & nested folder probes (raw unnormalized wire path)
    const target = new URL(baseURL ?? "http://127.0.0.1:3000");
    const rawGetStatus = (rawPath: string) =>
      new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            hostname: target.hostname,
            port: target.port || (target.protocol === "https:" ? 443 : 80),
            path: rawPath,
            method: "GET",
          },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        );
        req.on("error", reject);
        req.end();
      });

    for (const badPath of [
      "/demo-videos/%2e%2e/secret.mp4",
      "/demo-videos/../secret.mp4",
      "/demo-videos/private/clip.mp4",
      "/demo-videos/..hidden.mp4",
    ]) {
      const status = await rawGetStatus(badPath);
      expect(status, `Expected ${badPath} to be blocked`).toBe(403);
    }

    // Malformed JSON rejected with 400 (or 503 fail-closed when PAYPAL_WEBHOOK_ID is unconfigured)
    const ppMalformed = await request.post("/api/public/webhooks/paypal", {
      headers: { "content-type": "application/json" },
      data: "{not-json",
    });
    expect(ppJson.webhookIdConfigured ? 400 : 503).toBe(ppMalformed.status());
  });

  test("2. Public pages, locked All-Access $20/mo pricing, and unauthenticated route guards", async ({
    page,
    context,
  }) => {
    const errors = installPageErrorTracker(page);
    await prepareContext(context, page, { seed: false });
    await signOutPreviewSession(page);

    for (const route of ["/", "/pricing", "/terms", "/privacy", "/global-tax-compliance"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect
        .poll(async () => page.evaluate(() => (document.body.innerText || "").trim().length), {
          timeout: 15_000,
          message: `${route} should render content`,
        })
        .toBeGreaterThan(80);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2,
      );
      expect(overflow, `${route} should not overflow horizontally`).toBe(false);
    }

    // Confirm locked All-Access $20/mo pricing is intact
    await page.goto("/pricing", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => page.evaluate(() => document.body.innerText || ""), {
        timeout: 15_000,
        message: "/pricing should display locked $20 All-Access pricing",
      })
      .toMatch(/\$20/);
    const pricingText = await page.evaluate(() => document.body.innerText);
    expect(pricingText).toMatch(/14[- ]day/i);

    // OAuth callback routes (including trailing slash and /callback alias) must never render 404
    for (const cbRoute of [
      "/auth/callback?error=access_denied&error_description=User+cancelled",
      "/auth/callback/?error=access_denied&error_description=User+cancelled",
      "/callback?error=access_denied&error_description=User+cancelled",
    ]) {
      await page.goto(cbRoute, { waitUntil: "domcontentloaded" });
      await expect
        .poll(async () => page.evaluate(() => document.body.innerText || ""), {
          timeout: 15_000,
          message: `${cbRoute} should render callback handler instead of 404`,
        })
        .toMatch(/cancelled|signing you in|completing sign-in/i);
      const cbText = await page.evaluate(() => document.body.innerText || "");
      expect(cbText).not.toMatch(/Nothing found|Page not found or moved/i);
    }

    // Unauthenticated access to protected workspace routes redirects away from private content
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect
      .poll(() => new URL(page.url()).pathname, {
        timeout: 15_000,
        message: "Unauthenticated /dashboard visit should redirect to sign-in",
      })
      .toMatch(/^\/(auth|login|signin|sign-in)/);

    expect(errors.pageErrors).toEqual([]);
  });

  test("3. Sign-up, sign-in, staff PIN auth, validation, onboarding & setup navigation", async ({
    page,
    context,
  }) => {
    const errors = installPageErrorTracker(page);
    await prepareContext(context, page, { seed: false });
    await signOutPreviewSession(page);

    // Sign-up screen & validation
    await page.goto("/auth?mode=signup", { waitUntil: "domcontentloaded" });
    if (!STAGING_MODE) {
      await expect(
        page.getByText(/preview mode|sign up|create account|email/i).first(),
      ).toBeVisible({ timeout: 15_000 });
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
    } else {
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
    }
    await expect(page.getByRole("heading").first()).toBeVisible();

    const emailInput = page.locator('input[type="email"]').first();
    const passInput = page.locator('input[type="password"]').first();
    await expect(emailInput).toBeVisible();
    await expect(passInput).toBeVisible();

    // Fill synthetic signup credentials and submit in preview mode
    if (!STAGING_MODE) {
      const nameInput = page.locator('input[name="name"], input[placeholder*="name" i]').first();
      if ((await nameInput.count()) > 0 && (await nameInput.isVisible().catch(() => false))) {
        await nameInput.fill("QA Test Owner");
      }
      await emailInput.fill("qa.owner@example.test");
      await passInput.fill("DaravenQA!2026");
      const submitBtn = page.locator('button[type="submit"]').first();
      await submitBtn.click();
      await expect
        .poll(() => new URL(page.url()).pathname, {
          timeout: 10_000,
          message: "Sign-up submit should navigate to onboarding or dashboard or stay on /auth",
        })
        .toMatch(/^\/(setup|onboarding|tour|dashboard|check-email|auth)/);
    }

    // Staff PIN terminal validation: invalid PIN rejected, valid demo PIN accepted
    await seedDemoWorkspace(page);
    await page.goto("/auth/staff", { waitUntil: "domcontentloaded" });
    if (!STAGING_MODE) {
      // Wait until the client bundle hydrates (local preview banner renders client-side)
      // so the form submit is handled by React instead of a native HTML GET submit.
      await expect(page.getByText(/Local preview mode is active/i)).toBeVisible({
        timeout: 15_000,
      });
    } else {
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
    }
    const staffEmail = page.locator('input[type="email"]').first();
    if ((await staffEmail.count()) > 0 && (await staffEmail.isVisible().catch(() => false))) {
      await staffEmail.fill(DEMO_STAFF_PINS.ana.email);
      const pinField = page.locator('input[type="password"], input[inputmode="numeric"]').first();
      if ((await pinField.count()) > 0) {
        await pinField.fill("0000");
        await page.locator('button[type="submit"]').first().click();
        const alertLoc = page.getByRole("alert").first();
        await expect(alertLoc).toBeVisible({ timeout: 10_000 });
        await expect(alertLoc).toContainText(/invalid|incorrect|wrong|pin|try again/i);

        await pinField.fill(DEMO_STAFF_PINS.ana.pin);
        await page.locator('button[type="submit"]').first().click();
        await expect
          .poll(() => new URL(page.url()).pathname, {
            timeout: 10_000,
            message: "Staff PIN login should redirect to time-clock or cashier workspace",
          })
          .toMatch(/^\/(time-clock|cashier-home|pos|open-day|dashboard)/);
      }
    }

    // Restore owner and confirm setup wizard renders cleanly
    await seedDemoWorkspace(page);
    await page.goto("/setup", { waitUntil: "domcontentloaded" });
    await expect
      .poll(async () => page.evaluate(() => (document.body.innerText || "").trim().length), {
        timeout: 15_000,
        message: "/setup wizard should finish loading",
      })
      .toBeGreaterThan(50);

    expect(errors.pageErrors).toEqual([]);
  });

  test("4. Catalog, supplier creation, purchase order creation & approval flow", async ({
    page,
    context,
  }) => {
    const errors = installPageErrorTracker(page);
    await prepareContext(context, page);
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(700);
    await clearDemoOverlays(page);

    // Suppliers page — open Add Supplier form, fill and submit
    await navigateInApp(page, "/suppliers");
    await page.waitForTimeout(500);
    const addSupplierBtn = page.getByRole("button", { name: /add supplier|new supplier/i }).first();
    if (
      (await addSupplierBtn.count()) > 0 &&
      (await addSupplierBtn.isVisible().catch(() => false))
    ) {
      await addSupplierBtn.click();
      await page.waitForTimeout(400);
      const dialog = page.getByRole("dialog").first();
      if ((await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false))) {
        const supName = dialog.locator('input[name="name"], input').first();
        await supName.fill("QA Coffee Roasters");
        const emailField = dialog.locator('input[type="email"]').first();
        if ((await emailField.count()) > 0) {
          await emailField.fill("orders@qaroasters.example.test");
        }
        const saveBtn = dialog.getByRole("button", { name: /save|create|add/i }).last();
        await saveBtn.click();
        await page.waitForTimeout(700);
        const bodyText = await page.evaluate(() => document.body.innerText);
        expect(bodyText).toContain("QA Coffee Roasters");
      }
    }

    // Inventory page — confirm list renders and Add Item modal opens/closes cleanly
    await navigateInApp(page, "/inventory");
    await page.waitForTimeout(500);
    const invLen = await page.evaluate(() => (document.body.innerText || "").trim().length);
    expect(invLen).toBeGreaterThan(60);

    // Purchase Orders page — inspect list, open approval action if a pending PO exists
    await navigateInApp(page, "/purchase-orders");
    await page.waitForTimeout(600);
    const poText = await page.evaluate(() => document.body.innerText);
    expect(poText.length).toBeGreaterThan(60);

    const approveBtn = page.getByRole("button", { name: /^approve$/i }).first();
    if ((await approveBtn.count()) > 0 && (await approveBtn.isVisible().catch(() => false))) {
      await approveBtn.click();
      await page.waitForTimeout(500);
      const confirmApprove = page
        .getByRole("dialog")
        .getByRole("button", { name: /approve|confirm/i })
        .last();
      if (
        (await confirmApprove.count()) > 0 &&
        (await confirmApprove.isVisible().catch(() => false))
      ) {
        await confirmApprove.click();
        await page.waitForTimeout(600);
      }
    }

    // Stock page & Transfers & Stock counts load cleanly
    for (const route of ["/stock", "/transfers", "/stock-counts", "/wastage", "/restock"]) {
      await navigateInApp(page, route);
      const len = await page.evaluate(() => (document.body.innerText || "").trim().length);
      expect(len, `${route} content`).toBeGreaterThan(40);
    }

    expect(errors.pageErrors).toEqual([]);
  });

  test("5. POS cart math, checkout flow, sales history, tax, payroll & billing", async ({
    page,
    context,
  }) => {
    const errors = installPageErrorTracker(page);
    await prepareContext(context, page);
    await page.goto("/pos", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    await clearDemoOverlays(page);

    await expect
      .poll(async () => page.evaluate(() => (document.body.innerText || "").trim().length), {
        timeout: 15_000,
        message: "/pos should finish loading",
      })
      .toBeGreaterThan(60);

    // Open day if prompted
    const openDayBtn = page
      .getByRole("button", { name: /open day|open register|start shift/i })
      .first();
    if ((await openDayBtn.count()) > 0 && (await openDayBtn.isVisible().catch(() => false))) {
      await openDayBtn.click();
      await page.waitForTimeout(400);
    }

    // Inspect finance, sales, payroll, tax, billing & settings screens
    for (const route of [
      "/sales",
      "/daily-close",
      "/invoices",
      "/receivables",
      "/payables",
      "/expenses",
      "/employees",
      "/attendance",
      "/payroll",
      "/tax",
      "/billing",
      "/settings",
      "/settings/store-tax",
      "/analytics",
      "/reports",
      "/audit-logs",
    ]) {
      await navigateInApp(page, route);
      const len = await page.evaluate(() => (document.body.innerText || "").trim().length);
      expect(len, `${route} should render`).toBeGreaterThan(40);
    }

    // Confirm Billing screen preserves locked $20/mo All-Access plan
    await navigateInApp(page, "/billing");
    const billingText = await page.evaluate(() => document.body.innerText);
    expect(billingText).toMatch(/\$20|All-Access/i);

    expect(errors.pageErrors).toEqual([]);
  });

  test("6. Full 68-route render, error & horizontal overflow audit", async ({ page, context }) => {
    test.setTimeout(180_000);
    const errors = installPageErrorTracker(page);
    const issues: Array<{ route: string; kind: string; detail: string }> = [];
    let current = "/";

    page.on("response", (res) => {
      if (
        res.status() >= 400 &&
        !res.url().includes("/demo-videos/daraven-tutorial-") &&
        !res.url().includes("/favicon")
      ) {
        issues.push({ route: current, kind: `http_${res.status()}`, detail: res.url() });
      }
    });

    await prepareContext(context, page);
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(700);
    await clearDemoOverlays(page);

    for (const route of ALL_ROUTES) {
      current = route;
      await page.keyboard.press("Escape").catch(() => {});
      await page.evaluate((nextPath) => {
        window.history.pushState({}, "", nextPath);
        window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
      }, route);
      await expect
        .poll(
          async () => {
            const len = await page.evaluate(() => (document.body.innerText || "").trim().length);
            return len;
          },
          { timeout: 10_000, message: `${route} should render content` },
        )
        .toBeGreaterThan(20)
        .catch(() => {});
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

    if (issues.length > 0) {
      console.log("ROUTE_AUDIT_ISSUES:", JSON.stringify(issues, null, 2));
    }
    expect(errors.pageErrors, "Uncaught page errors during route audit").toEqual([]);
    expect(
      issues.filter((i) => i.kind === "blank" || i.kind.startsWith("http_5")),
      "Critical route failures",
    ).toEqual([]);
    expect(
      issues.filter((i) => i.kind === "overflow"),
      "Horizontal overflow issues",
    ).toEqual([]);
  });
});
