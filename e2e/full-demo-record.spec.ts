import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { DEMO_STAFF_PINS } from "./demo-seed";
import {
  clearDemoOverlays,
  enableLocalPreviewMode,
  installPageErrorTracker,
  navigateInApp,
  pause,
  restoreOwnerPreviewSession,
  seedDemoWorkspace,
  signOutPreviewSession,
  smoothScrollTo,
  waitForAppIdle,
} from "./demo-helpers";
import { FULL_DEMO_BEATS, getFullDemoChapter } from "./full-demo-script";

type AudioManifest = {
  voice: string;
  rate: string;
  pitch?: string;
  totalMs: number;
  beats: Record<
    string,
    {
      id: string;
      chapterId: string;
      caption: string;
      narration: string;
      file: string;
      durationMs: number;
    }
  >;
};

type CueRecord = {
  beatId: string;
  chapterId: string;
  caption: string;
  audioFile: string;
  startMs: number;
  durationMs: number;
};

type ChapterRecord = {
  id: string;
  number: string;
  label: string;
  description: string;
  timeSec: number;
};

const AUDIO_MANIFEST_PATH = path.resolve("test-results/full-demo-audio/manifest.json");
const PARTS_DIR = path.resolve("test-results/full-demo-parts");

const REQUESTED_MODE = (process.env.FULL_DEMO_MODE ?? "desktop").toLowerCase();
const IS_MOBILE = REQUESTED_MODE === "mobile";
const IS_TABLET = REQUESTED_MODE === "tablet";
const MODE: "desktop" | "tablet" | "mobile" = IS_MOBILE
  ? "mobile"
  : IS_TABLET
    ? "tablet"
    : "desktop";

const PART = Number.parseInt(process.env.FULL_DEMO_PART ?? "1", 10);

const VIEWPORT = IS_MOBILE
  ? { width: 360, height: 640 }
  : IS_TABLET
    ? { width: 960, height: 720 }
    : { width: 1280, height: 720 };

const RAW_VIDEO_SIZE = IS_MOBILE
  ? { width: 360, height: 640 }
  : IS_TABLET
    ? { width: 960, height: 720 }
    : { width: 1280, height: 720 };

function loadManifest(): AudioManifest {
  if (!fs.existsSync(AUDIO_MANIFEST_PATH)) {
    throw new Error(
      `Missing audio manifest at ${AUDIO_MANIFEST_PATH}. Run: npx tsx scripts/generate-full-demo-audio.mjs`,
    );
  }
  return JSON.parse(fs.readFileSync(AUDIO_MANIFEST_PATH, "utf8")) as AudioManifest;
}

async function gentlyBrowsePage(page: Page, scrollStops: number[] = [420, 860]): Promise<void> {
  const maxScroll = await page.evaluate(() =>
    Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
  );
  if (maxScroll < 80) {
    await pause(page, 1600);
    return;
  }
  for (const stop of scrollStops) {
    const clamped = Math.min(stop, maxScroll);
    if (clamped < 80) continue;
    await smoothScrollTo(page, clamped, 12);
    await pause(page, 1300);
  }
  await smoothScrollTo(page, 0, 10);
}

test.describe(`Daraven Full Narrated Demo (${MODE} · part ${PART})`, () => {
  test(`records part ${PART} cleanly in ${MODE} format`, async ({ browser }) => {
    test.setTimeout(900_000);
    const manifest = loadManifest();

    const rawDir = path.resolve(`/tmp/pw-full-demo-${MODE}-p${PART}`);
    fs.mkdirSync(PARTS_DIR, { recursive: true });
    fs.rmSync(rawDir, { recursive: true, force: true });
    fs.mkdirSync(rawDir, { recursive: true });

    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 1,
      isMobile: IS_MOBILE,
      hasTouch: IS_MOBILE || IS_TABLET,
      colorScheme: "light",
      serviceWorkers: "block",
      recordVideo: {
        dir: rawDir,
        size: RAW_VIDEO_SIZE,
      },
    });
    await enableLocalPreviewMode(context);

    const page = await context.newPage();
    const errors = installPageErrorTracker(page);
    const video = page.video();

    const cues: CueRecord[] = [];
    const chapters: ChapterRecord[] = [];
    const seenChapters = new Set<string>();
    const recordingStartMs = Date.now();
    let dashboardPosterOffsetSec: number | null = null;

    const startBeat = async (beatId: string): Promise<{ endAtMs: number; durationMs: number }> => {
      const def = FULL_DEMO_BEATS.find((b) => b.id === beatId);
      const audio = manifest.beats[beatId];
      if (!def || !audio) {
        throw new Error(`Missing beat definition or audio for "${beatId}"`);
      }
      const ch = getFullDemoChapter(def.chapterId);
      const nowOffsetMs = Math.max(0, Date.now() - recordingStartMs);

      if (!seenChapters.has(ch.id)) {
        seenChapters.add(ch.id);
        chapters.push({
          id: ch.id,
          number: ch.number,
          label: `${ch.number} · ${ch.title}`,
          description: ch.description,
          timeSec: Math.max(0, Math.round(nowOffsetMs / 1000)),
        });
      }

      cues.push({
        beatId,
        chapterId: ch.id,
        caption: def.caption,
        audioFile: audio.file,
        startMs: nowOffsetMs,
        durationMs: audio.durationMs,
      });

      return { endAtMs: Date.now() + audio.durationMs, durationMs: audio.durationMs };
    };

    const waitBeatEnd = async (handle: { endAtMs: number }, tailMs = 350) => {
      const remaining = handle.endAtMs - Date.now();
      if (remaining > 0) await page.waitForTimeout(remaining);
      if (tailMs > 0) await page.waitForTimeout(tailMs);
    };

    const goSpa = async (targetPath: string) => {
      await page.keyboard.press("Escape").catch(() => {});
      await page.evaluate((nextPath) => {
        window.history.pushState({}, "", nextPath);
        window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
      }, targetPath);
      await page
        .waitForURL((url) => url.pathname === targetPath, { timeout: 10_000 })
        .catch(() => {});
      await waitForAppIdle(page);
      await clearDemoOverlays(page);
    };

    const visitBeat = async (
      beatId: string,
      targetPath: string,
      scrollStops: number[] = [420, 860],
      afterVisit?: () => Promise<void>,
    ) => {
      await goSpa(targetPath);
      const b = await startBeat(beatId);
      if (afterVisit) {
        await afterVisit();
      } else {
        await gentlyBrowsePage(page, scrollStops);
      }
      await waitBeatEnd(b);
    };

    if (PART === 1) {
      // Chapter 01: Public Site & Signup
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      const b1 = await startBeat("c01_welcome");
      await pause(page, 2000);
      await smoothScrollTo(page, 520, 12);
      await waitBeatEnd(b1);

      const b2 = await startBeat("c01_home_scroll");
      await gentlyBrowsePage(page, [1100, 1850, 2500]);
      await waitBeatEnd(b2);

      await visitBeat("c01_solutions_pos", "/solutions/pos", [480, 1020]);
      await visitBeat("c01_tax_page", "/global-tax-compliance", [480, 1020]);
      await visitBeat("c01_accounting_page", "/inventory-accounting", [480, 1020]);
      await visitBeat("c01_dropship_page", "/dropshipping-suppliers", [480, 1020]);
      await visitBeat("c01_pricing", "/pricing", [460, 920]);

      await page.goto("/auth?mode=signup", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      const bSign = await startBeat("c01_signup");
      const nameInput = page.locator('input[placeholder="Enter your full name"]');
      if (await nameInput.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await nameInput.fill("Marco Villanueva");
        await page.locator('input[type="email"]').fill("owner@roastery.ph");
        await page.locator('input[type="password"]').fill("Daraven2026!");
        await pause(page, 900);
      }
      const submitBtn = page.locator('form button[type="submit"]').first();
      if (await submitBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await submitBtn.click();
      } else {
        const previewBtn = page.getByRole("button", { name: /Open preview shop setup/i }).first();
        if (await previewBtn.isVisible().catch(() => false)) await previewBtn.click();
      }
      await page.waitForURL(/\/setup|\/onboarding/, { timeout: 15_000 }).catch(() => {});
      await waitForAppIdle(page);
      await waitBeatEnd(bSign);

      // Chapter 02: Setup Wizard & Tour
      if (!page.url().includes("/setup")) {
        await page.goto("/setup", { waitUntil: "domcontentloaded" });
        await waitForAppIdle(page);
      }
      const bS1 = await startBeat("c02_setup_step1");
      const cafeBtn = page.getByRole("button", { name: /Food or cafe/i }).first();
      if (await cafeBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await cafeBtn.click();
        await pause(page, 600);
      }
      const shopNameInput = page.locator("#setup-shop-name");
      if (await shopNameInput.isVisible().catch(() => false)) {
        await shopNameInput.fill("Daraven Roastery & Cafe");
        await pause(page, 600);
      }
      const nextBtn = page.getByRole("button", { name: /^Next$/i }).first();
      if (await nextBtn.isVisible().catch(() => false)) await nextBtn.click();
      await waitBeatEnd(bS1);

      const bS2 = await startBeat("c02_setup_step2");
      const countrySelect = page.locator("#setup-country");
      if (await countrySelect.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await countrySelect.selectOption("PH").catch(() => {});
        await pause(page, 600);
      }
      const cityInput = page.locator("#setup-city");
      if (await cityInput.isVisible().catch(() => false)) await cityInput.fill("Makati City");
      const vatBtn = page.getByRole("button", { name: /VAT-registered/i }).first();
      if (await vatBtn.isVisible().catch(() => false)) {
        await vatBtn.click();
        await pause(page, 500);
      }
      const finishBtn = page.getByRole("button", { name: /Finish setup/i }).first();
      if (await finishBtn.isVisible().catch(() => false)) await finishBtn.click();
      await page.waitForURL(/\/tour|\/dashboard/, { timeout: 15_000 }).catch(() => {});
      await waitForAppIdle(page);
      await waitBeatEnd(bS2);

      if (!page.url().includes("/tour")) await goSpa("/tour");
      const bTour = await startBeat("c02_tour");
      for (let slide = 0; slide < 2; slide++) {
        await pause(page, 1900);
        const slideNext = page.getByRole("button", { name: /^Next$/i }).first();
        if (await slideNext.isVisible().catch(() => false)) await slideNext.click();
      }
      await pause(page, 1600);
      const goBtn = page.getByRole("button", { name: /Go to my shop/i }).first();
      if (await goBtn.isVisible().catch(() => false)) await goBtn.click();
      await page.waitForURL(/\/dashboard/, { timeout: 15_000 }).catch(() => {});
      await waitBeatEnd(bTour);

      // Seed rich cafe operational data for Chapters 03–04
      await seedDemoWorkspace(page);
      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      await clearDemoOverlays(page);
      dashboardPosterOffsetSec = Math.max(
        2,
        Math.round((Date.now() - recordingStartMs) / 1000) + 2,
      );

      // Chapter 03: Dashboard & Search
      const bDash = await startBeat("c03_dashboard");
      await pause(page, 2800);
      await waitBeatEnd(bDash);

      const bDashS = await startBeat("c03_dashboard_scroll");
      await gentlyBrowsePage(page, [460, 920]);
      await waitBeatEnd(bDashS);

      await visitBeat("c03_cashier_home", "/cashier-home", [380, 720]);
      await visitBeat("c03_search", "/search", [320], async () => {
        const input = page.locator("input[type='search'], input[type='text']").first();
        if (await input.isVisible().catch(() => false)) {
          await input.fill("Latte");
          await pause(page, 1800);
        }
        await gentlyBrowsePage(page, [320]);
      });
      await visitBeat("c03_notifications", "/notifications", [380, 720]);

      // Chapter 04: Catalog & Labels
      await visitBeat("c04_stock", "/stock", [360]);
      const bStS = await startBeat("c04_stock_scroll");
      await gentlyBrowsePage(page, [540, 1080]);
      await waitBeatEnd(bStS);

      await visitBeat("c04_inventory", "/inventory", [420, 860]);
      await visitBeat("c04_categories", "/categories", [360]);
      await visitBeat("c04_variants", "/variants", [360]);
      await visitBeat("c04_units", "/units", [360]);
      await visitBeat("c04_bulk_edit", "/bulk-edit", [360, 720]);
      await visitBeat("c04_barcodes", "/barcode-generator", [400]);
      await visitBeat("c04_print_labels", "/print-labels", [400]);
    } else if (PART === 2) {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      await seedDemoWorkspace(page);
      await page.goto("/recipes", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      await clearDemoOverlays(page);

      // Chapter 05: Production & Stock Ops
      await visitBeat("c05_recipes", "/recipes", [420, 860]);
      await visitBeat("c05_batches", "/batches", [380, 720]);
      await visitBeat("c05_serials", "/serials", [380]);
      await visitBeat("c05_stock_counts", "/stock-counts", [380]);
      await visitBeat("c05_transfers", "/transfers", [380]);
      await visitBeat("c05_wastage", "/wastage", [380]);
      await visitBeat("c05_restock", "/restock", [380]);

      // Chapter 06: Suppliers & Purchasing
      await visitBeat("c06_suppliers", "/suppliers", [380]);
      await visitBeat("c06_po", "/purchase-orders", [420, 780]);
      await visitBeat("c06_supplier_returns", "/supplier-returns", [380]);
      await visitBeat("c06_costing", "/costing-calculator", [420, 860]);

      // Chapter 07: Customers & Loyalty
      await visitBeat("c07_customers", "/customers", [380]);
      await visitBeat("c07_statement", "/customer-statement", [380]);
      await visitBeat("c07_loyalty", "/loyalty", [380]);
      await visitBeat("c07_gift_cards", "/gift-cards", [380]);
      await visitBeat("c07_promos", "/promos", [380]);
      await visitBeat("c07_tables", "/tables", [420, 820]);

      // Chapter 08: Team, Time Clock & Payslips
      await visitBeat("c08_employees", "/employees", [320]);

      const bAdd = await startBeat("c08_add_staff");
      const addBtn = page.getByRole("button", { name: /^Add staff$/i }).first();
      if (await addBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await addBtn.click();
        await pause(page, 600);
        await page.getByPlaceholder("Full name").fill("Marco Villanueva");
        await page.getByPlaceholder("EMP-0001", { exact: true }).fill("EMP-0004");
        await page.getByPlaceholder("Mobile number").fill("+63 917 554 2219");
        await page.getByPlaceholder("0", { exact: true }).first().fill("700");
        await page.getByPlaceholder("name@company.com").fill("marco@roastery.ph");
        await page.getByPlaceholder("4 to 6 digit passcode").fill("4826");
        await pause(page, 1200);
        await page.getByRole("button", { name: /Save staff member/i }).click();
        await expect(page.getByRole("button", { name: /Marco Villanueva/i }).first()).toBeVisible({
          timeout: 10_000,
        });
      }
      await pause(page, 1200);
      await waitBeatEnd(bAdd);

      const bBadge = await startBeat("c08_edit_badge");
      await page.getByText(DEMO_STAFF_PINS.ana.name).first().click();
      await pause(page, 2000);
      const dialog = page.locator('[role="dialog"]').first();
      if ((await dialog.count()) > 0) {
        await dialog
          .evaluate((el) => el.scrollTo({ top: 380, behavior: "smooth" }))
          .catch(() => {});
        await pause(page, 2000);
      }
      await page.keyboard.press("Escape");
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      await waitBeatEnd(bBadge);

      await signOutPreviewSession(page);
      await page.goto("/auth/staff", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      const bLogin = await startBeat("c08_staff_login");
      const staffEmail = page.locator("#staff-login-email");
      if (await staffEmail.isVisible({ timeout: 6_000 }).catch(() => false)) {
        await staffEmail.fill(DEMO_STAFF_PINS.ana.email);
        await page.locator("#staff-login-pin").fill(DEMO_STAFF_PINS.ana.pin);
        await pause(page, 800);
        await page.getByRole("button", { name: /Open my workspace/i }).click();
        await page.waitForURL(/\/time-clock/, { timeout: 15_000 }).catch(() => {});
        await waitForAppIdle(page);
      }
      await waitBeatEnd(bLogin);

      const bTc = await startBeat("c08_time_clock");
      const idInput = page.getByPlaceholder(/EMP-0001/i);
      if (await idInput.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await idInput.click();
        await idInput.fill(DEMO_STAFF_PINS.ana.code);
        await pause(page, 800);
        await idInput.press("Enter");
        await pause(page, 1800);
      }
      await waitBeatEnd(bTc);

      const bTcF = await startBeat("c08_time_clock_filters");
      for (const label of [/^On shift/i, /^Off today/i, /^All/i]) {
        const btn = page.getByRole("button", { name: label }).first();
        if (await btn.isVisible().catch(() => false)) {
          await btn.click();
          await pause(page, 1000);
        }
      }
      await gentlyBrowsePage(page, [420]);
      await waitBeatEnd(bTcF);

      await restoreOwnerPreviewSession(page);
      await visitBeat("c08_attendance", "/attendance", [320]);

      const bDrawer = await startBeat("c08_payslip_drawer");
      const anaRow = page.locator("tbody tr", { hasText: DEMO_STAFF_PINS.ana.name }).first();
      if (await anaRow.isVisible().catch(() => false)) {
        await anaRow.click();
        await pause(page, 3200);
        await page.keyboard.press("Escape");
        await pause(page, 600);
      }
      await waitBeatEnd(bDrawer);

      await visitBeat("c08_payroll", "/payroll", [400, 820]);
    } else if (PART === 3) {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      await seedDemoWorkspace(page);
      await page.goto("/open-day", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      await clearDemoOverlays(page);

      // Chapter 09: POS & Cash Drawer
      await visitBeat("c09_open_day", "/open-day", [380]);

      await navigateInApp(page, "/pos");
      await waitForAppIdle(page);
      await clearDemoOverlays(page);
      const openingCashInput = page.getByLabel(/Opening drawer cash/i);
      if (await openingCashInput.isVisible({ timeout: 2_500 }).catch(() => false)) {
        await openingCashInput.fill("1000");
        const openTillBtn = page.getByRole("button", { name: /Open till/i });
        if (await openTillBtn.isVisible().catch(() => false)) {
          await openTillBtn.click();
          await pause(page, 600);
        }
      }

      const bCart = await startBeat("c09_pos_cart");
      for (const itemName of ["Spanish Oat Latte", "Butter Croissant", "Sea Salt Cold Brew"]) {
        const cardBtn = page.getByRole("button", { name: new RegExp(itemName, "i") }).first();
        if (await cardBtn.isVisible({ timeout: 4_000 }).catch(() => false)) {
          await cardBtn.click();
          await pause(page, 650);
        }
      }
      await waitBeatEnd(bCart);

      const bCharge = await startBeat("c09_pos_charge");
      const continueBtn = page.locator("button:visible", { hasText: /^Continue/i }).first();
      if (await continueBtn.isVisible({ timeout: 8_000 }).catch(() => false)) {
        await continueBtn.click();
        await pause(page, 1200);
      }
      const completeBtn = page.locator("button:visible", { hasText: /Complete sale/i }).first();
      if (await completeBtn.isVisible({ timeout: 8_000 }).catch(() => false)) {
        await completeBtn.click();
        await pause(page, 1200);
      }
      await waitBeatEnd(bCharge);

      const bReceipt = await startBeat("c09_pos_receipt");
      await gentlyBrowsePage(page, [420]);
      const newSaleBtn = page.getByRole("button", { name: /New sale/i }).first();
      if (await newSaleBtn.isVisible({ timeout: 6_000 }).catch(() => false)) {
        await newSaleBtn.click();
      }
      await waitBeatEnd(bReceipt);

      await visitBeat("c09_offline_queue", "/offline-queue", [360]);
      await visitBeat("c09_cash_drawer", "/cash-drawer", [380]);

      // Chapter 10: Sales & Daily Close
      await visitBeat("c10_sales", "/sales", [380], async () => {
        const allDatesBtn = page.getByRole("button", { name: /^All dates$/i }).first();
        if (await allDatesBtn.isVisible().catch(() => false)) {
          await allDatesBtn.click();
          await pause(page, 900);
        }
        await gentlyBrowsePage(page, [420, 820]);
      });

      await visitBeat("c10_daily_close", "/daily-close", [380]);
      const bEj = await startBeat("c10_ejournal");
      await gentlyBrowsePage(page, [560, 1120]);
      await waitBeatEnd(bEj);

      // Chapter 11: Money, Tax & Gmail
      await visitBeat("c11_money", "/money", [420, 860]);
      await visitBeat("c11_cash_flow", "/cash-flow", [420, 820]);
      await page.keyboard.press("Escape").catch(() => {});
      await pause(page, 300);
      await visitBeat("c11_invoices", "/invoices", [380, 760]);
      await visitBeat("c11_receivables", "/receivables", [380]);
      await visitBeat("c11_payables", "/payables", [380]);
      await visitBeat("c11_expenses", "/expenses", [380]);
      await visitBeat("c11_tax", "/tax", [440, 900]);
      await visitBeat("c11_gmail", "/gmail", [380]);

      // Chapter 12: Reports, Billing & Settings
      await visitBeat("c12_analytics", "/analytics", [440, 900]);
      await visitBeat("c12_reports", "/reports", [440, 900]);
      await visitBeat("c12_audit_logs", "/audit-logs", [400]);
      await visitBeat("c12_backup", "/backup", [380]);
      await visitBeat("c12_billing", "/billing", [420, 820]);
      await visitBeat("c12_settings", "/settings", [460, 940]);
      await visitBeat("c12_store_tax", "/settings/store-tax", [420, 860]);
      await visitBeat("c12_text_size", "/text-size", [320]);
      await visitBeat("c12_help", "/help", [420, 820]);

      await goSpa("/dashboard");
      await smoothScrollTo(page, 0, 10);
      const bOut = await startBeat("c12_outro");
      await waitBeatEnd(bOut, 1200);
    }

    await context.close();
    if (!video) throw new Error("Missing Playwright video handle");

    const partWebm = path.join(PARTS_DIR, `${MODE}-part${PART}.webm`);
    const partMeta = path.join(PARTS_DIR, `${MODE}-part${PART}.json`);
    await video.saveAs(partWebm);
    fs.writeFileSync(
      partMeta,
      JSON.stringify(
        {
          mode: MODE,
          part: PART,
          webmPath: partWebm,
          dashboardPosterOffsetSec,
          cues,
          chapters,
          pageErrors: errors.pageErrors,
        },
        null,
        2,
      ),
    );
    fs.rmSync(rawDir, { recursive: true, force: true });

    console.log(
      `[${MODE} PART ${PART}] Saved ${partWebm} — beats=${cues.length}, pageErrors=${errors.pageErrors.length}`,
    );
    expect(errors.pageErrors).toEqual([]);
  });
});
