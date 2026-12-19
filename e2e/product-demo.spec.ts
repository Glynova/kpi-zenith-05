import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { DEMO_STAFF_PINS } from "./demo-seed";
import {
  clearDemoOverlays,
  enableLocalPreviewMode,
  gentleSweepDown,
  hoverAndClick,
  installPageErrorTracker,
  navigateInApp,
  pause,
  restoreOwnerPreviewSession,
  seedDemoWorkspace,
  signOutPreviewSession,
  smoothScrollTo,
  waitForAppIdle,
} from "./demo-helpers";

const PUBLIC_VIDEO_DIR = path.resolve("public/demo-videos");
const WEBM_OUTPUT_PATH = path.join(PUBLIC_VIDEO_DIR, "daraven-demo.webm");
const MP4_OUTPUT_PATH = path.join(PUBLIC_VIDEO_DIR, "daraven-demo.mp4");
const CHAPTERS_OUTPUT_PATH = path.join(PUBLIC_VIDEO_DIR, "chapters.json");

type ChapterMarker = {
  id: string;
  label: string;
  description: string;
  timeSec: number;
};

test.describe("Daraven Product Demo (End-to-End 1280x720)", () => {
  test("records full 5-flow product demo cleanly", async ({ browser }) => {
    fs.mkdirSync(PUBLIC_VIDEO_DIR, { recursive: true });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      colorScheme: "light",
      deviceScaleFactor: 1,
      serviceWorkers: "block",
      recordVideo: {
        dir: PUBLIC_VIDEO_DIR,
        size: { width: 1280, height: 720 },
      },
    });
    await enableLocalPreviewMode(context);

    const page = await context.newPage();
    const errors = installPageErrorTracker(page);
    const video = page.video();
    const startedAtMs = Date.now();
    const chapters: ChapterMarker[] = [];

    const markChapter = (id: string, label: string, description: string) => {
      const timeSec = Math.max(0, Math.round((Date.now() - startedAtMs) / 1000));
      chapters.push({ id, label, description, timeSec });
    };

    // ------------------------------------------------------------------
    // ACT 1: Public Landing Page & Pricing
    // ------------------------------------------------------------------
    await test.step("Act 1: Public landing & pricing", async () => {
      markChapter("landing", "1 · Landing & Pricing", "Public homepage, live feed & plans");
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      await expect(page.locator("body")).toContainText(/Daraven/i);
      await pause(page, 1800);

      await gentleSweepDown(page, [650, 1400, 2250], 1000);

      await navigateInApp(page, "/pricing");
      await expect(page.locator("body")).toContainText(/pricing|plan|month/i);
      await pause(page, 1500);
      await gentleSweepDown(page, [650, 1300], 900);
    });

    // Seed the Daraven Roastery & Cafe demo workspace in local preview mode
    await seedDemoWorkspace(page);

    // ------------------------------------------------------------------
    // ACT 2: Executive Dashboard Overview
    // ------------------------------------------------------------------
    await test.step("Act 2: Executive Dashboard overview", async () => {
      markChapter("dashboard", "2 · Dashboard", "Executive overview for Daraven Roastery & Cafe");
      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      await clearDemoOverlays(page);
      await expect(page.locator("body")).toContainText("Daraven Roastery & Cafe");
      await pause(page, 1800);
      await gentleSweepDown(page, [480, 960], 950);
    });

    // ------------------------------------------------------------------
    // ACT 3: Inventory, Recipes/BOM, Barcodes & Purchase Orders
    // ------------------------------------------------------------------
    await test.step("Act 3: Stock, Recipes, Barcode Generator & POs", async () => {
      markChapter("inventory", "3 · Stock & POs", "Inventory, recipes, barcodes & purchase orders");
      await navigateInApp(page, "/stock");
      await expect(page.locator("body")).toContainText("Spanish Oat Latte");
      await pause(page, 1700);
      await gentleSweepDown(page, [460], 850);

      await navigateInApp(page, "/recipes");
      await expect(page.locator("body")).toContainText("Specialty Latte & Croissant");
      await pause(page, 1700);
      await smoothScrollTo(page, 420, 10);
      await pause(page, 850);

      await navigateInApp(page, "/barcode-generator");
      await pause(page, 1600);
      await smoothScrollTo(page, 450, 10);
      await pause(page, 850);

      await navigateInApp(page, "/purchase-orders");
      await expect(page.locator("body")).toContainText("PO-2026-0142");
      await pause(page, 1600);
      await smoothScrollTo(page, 400, 10);
      await pause(page, 750);
    });

    // ------------------------------------------------------------------
    // ACT 4: Staff IDs, PIN Sign-In, Time-in Scanner & Attendance
    // ------------------------------------------------------------------
    await test.step("Act 4: Staff IDs, /auth/staff PIN login, /time-clock & /attendance", async () => {
      markChapter(
        "staff",
        "4 · Staff & Time Clock",
        "Employee IDs, PIN login, EMP-0001 clock-in & shifts",
      );
      await navigateInApp(page, "/employees");
      await expect(page.locator("body")).toContainText("EMP-0001");
      await expect(page.locator("body")).toContainText("Ana Cruz");
      await pause(page, 1800);
      await smoothScrollTo(page, 420, 10);
      await pause(page, 850);

      // Sign out owner to demonstrate real staff PIN login
      await signOutPreviewSession(page);
      await page.goto("/auth/staff", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      await expect(page.locator("#staff-login-email")).toBeVisible();
      await pause(page, 1100);

      await page.locator("#staff-login-email").fill(DEMO_STAFF_PINS.ana.email);
      await pause(page, 450);
      await page.locator("#staff-login-pin").fill(DEMO_STAFF_PINS.ana.pin);
      await pause(page, 550);
      await hoverAndClick(page, page.getByRole("button", { name: /Open my workspace/i }), 450);

      // Verify redirect to Time-in / Time-out ID scanner
      await page.waitForURL(/\/time-clock/, { timeout: 15_000 });
      await waitForAppIdle(page);
      const idInput = page.locator("#time-clock-employee-id");
      await expect(idInput).toBeVisible();
      await pause(page, 1000);

      // Simulate scanning/typing EMP-0001 and clocking Ana in
      await idInput.fill(DEMO_STAFF_PINS.ana.code);
      await pause(page, 600);
      await hoverAndClick(page, page.getByRole("button", { name: /Time in \/ out/i }), 450);

      await expect(page.locator("body")).toContainText(/Ana Cruz/i);
      await expect(page.locator("body")).toContainText(/On shift|clocked in|Time-in/i);
      await pause(page, 1800);

      // Restore owner session to inspect Attendance & Pay Review
      await restoreOwnerPreviewSession(page);
      await navigateInApp(page, "/attendance");
      await expect(page.locator("body")).toContainText("Ana Cruz");
      await pause(page, 1800);
      await gentleSweepDown(page, [480], 950);
    });

    // ------------------------------------------------------------------
    // ACT 5: POS Checkout, Receipt Preview, Sales & Daily Close
    // ------------------------------------------------------------------
    await test.step("Act 5: POS Checkout, Receipt, Sales & Daily Close", async () => {
      markChapter("pos", "5 · POS & Daily Close", "Checkout, VAT receipt, sales & daily audit");
      await navigateInApp(page, "/pos");
      await pause(page, 1100);

      // Open cash drawer if prompt is visible
      const openingCashInput = page.getByLabel(/Opening drawer cash/i);
      if (await openingCashInput.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await openingCashInput.fill("1000");
        await pause(page, 400);
        const openTillBtn = page.getByRole("button", { name: /Open till/i });
        if (await openTillBtn.isVisible().catch(() => false)) {
          await hoverAndClick(page, openTillBtn, 350);
        }
        await pause(page, 700);
      }

      // Add items to the cart via each product card button
      const addPosItem = async (itemName: string) => {
        const cardBtn = page.getByRole("button", { name: new RegExp(itemName, "i") }).first();
        await hoverAndClick(page, cardBtn, 380);
      };

      await addPosItem("Spanish Oat Latte");
      await addPosItem("Butter Croissant");
      await addPosItem("Sea Salt Cold Brew");
      await pause(page, 1000);

      // Move from cart to Charge screen
      const continueBtn = page.getByRole("button", { name: /^Continue$/i }).first();
      await expect(continueBtn).toBeVisible({ timeout: 10_000 });
      await hoverAndClick(page, continueBtn, 450);
      await pause(page, 950);

      const completeBtn = page.getByRole("button", { name: /Complete sale/i }).first();
      await expect(completeBtn).toBeVisible({ timeout: 10_000 });
      await hoverAndClick(page, completeBtn, 550);

      // Show receipt preview briefly
      const newSaleBtn = page.getByRole("button", { name: /New sale/i });
      await expect(newSaleBtn).toBeVisible({ timeout: 10_000 });
      await pause(page, 2600);
      await hoverAndClick(page, newSaleBtn, 350);
      await pause(page, 450);

      await navigateInApp(page, "/sales");
      await expect(page.locator("body")).toContainText("SI-000415");
      await expect(page.locator("body")).toContainText("₱500");
      await pause(page, 1200);
      const allDatesBtn = page.getByRole("button", { name: /^All dates$/i });
      if (await allDatesBtn.isVisible().catch(() => false)) {
        await hoverAndClick(page, allDatesBtn, 350);
        await pause(page, 1200);
      }
      await smoothScrollTo(page, 400, 10);
      await pause(page, 800);

      await navigateInApp(page, "/daily-close");
      await expect(page.getByRole("heading", { name: /Daily close & audit/i })).toBeVisible();
      await pause(page, 1600);
      await smoothScrollTo(page, 480, 10);
      await pause(page, 900);
    });

    // ------------------------------------------------------------------
    // ACT 6: Money, Invoices, Expenses, Tax Hub & Reports
    // ------------------------------------------------------------------
    await test.step("Act 6: Money, Invoices, Expenses, Tax Hub & Reports", async () => {
      markChapter(
        "money",
        "6 · Money, Tax & Reports",
        "Account deck, invoices, expenses & reports",
      );
      await navigateInApp(page, "/money");
      await expect(page.locator("body")).toContainText(
        /Store Cash Vault|GCash Merchant Wallet|Money/i,
      );
      await pause(page, 1800);
      await gentleSweepDown(page, [480], 950);

      await navigateInApp(page, "/invoices");
      await expect(page.locator("body")).toContainText("INV-2026-0088");
      await pause(page, 1500);
      await smoothScrollTo(page, 380, 10);
      await pause(page, 750);

      await navigateInApp(page, "/expenses");
      await expect(page.locator("body")).toContainText("Salcedo Storefront Rent");
      await pause(page, 1400);

      await navigateInApp(page, "/tax");
      await pause(page, 1600);
      await smoothScrollTo(page, 480, 10);
      await pause(page, 850);

      await navigateInApp(page, "/reports");
      await pause(page, 1600);
      await gentleSweepDown(page, [480], 900);

      // Closing frame back on Executive Dashboard
      await navigateInApp(page, "/dashboard");
      await pause(page, 2200);
    });

    await context.close();

    // Save recorded WebM to stable path inside public/demo-videos
    if (video) {
      const recordedPath = await video.path();
      if (recordedPath !== WEBM_OUTPUT_PATH) {
        fs.copyFileSync(recordedPath, WEBM_OUTPUT_PATH);
        try {
          fs.unlinkSync(recordedPath);
        } catch {
          // ignore cleanup failure
        }
      }
    }

    // Export MP4 (H.264 yuv420p + faststart) for instant browser playback
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-i",
        WEBM_OUTPUT_PATH,
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        MP4_OUTPUT_PATH,
      ],
      { stdio: "inherit" },
    );

    fs.writeFileSync(CHAPTERS_OUTPUT_PATH, JSON.stringify(chapters, null, 2));

    expect(fs.existsSync(WEBM_OUTPUT_PATH)).toBe(true);
    expect(fs.existsSync(MP4_OUTPUT_PATH)).toBe(true);
    expect(
      errors.pageErrors,
      `Uncaught page errors detected during demo:\n${errors.pageErrors.join("\n")}`,
    ).toEqual([]);
  });
});
