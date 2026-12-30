import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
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
import {
  cueClick,
  cueFill,
  installTutorialOverlay,
  setOverlayBeat,
  type OverlayPlacement,
} from "./tutorial-overlay";
import { TUTORIAL_BEATS, getChapterForId } from "./tutorial-script";
// @ts-expect-error ESM script module without declaration file
import { muxTutorialMedia } from "../scripts/mux-tutorial-media.mjs";

type AudioManifest = {
  voice: string;
  rate: string;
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

const AUDIO_MANIFEST_PATH = path.resolve("test-results/tutorial-audio/manifest.json");
const PUBLIC_VIDEO_DIR = path.resolve("public/demo-videos");
const RAW_VIDEO_DIR = path.resolve("test-results/tutorial-raw");

const REQUESTED_MODE = (process.env.TUTORIAL_MODE ?? "desktop").toLowerCase();
const IS_MOBILE = REQUESTED_MODE === "mobile";
const IS_TABLET = REQUESTED_MODE === "tablet";
const MODE: "desktop" | "tablet" | "mobile" = IS_MOBILE
  ? "mobile"
  : IS_TABLET
    ? "tablet"
    : "desktop";

// Native 16:9 for desktop (1280x720), native 4:3 for tablet (960x720),
// and exact 9:16 CSS capture for mobile (360x640 @ 1x, upscaled post-mux to 720x1280).
const VIEWPORT = IS_MOBILE
  ? { width: 360, height: 640 }
  : IS_TABLET
    ? { width: 960, height: 720 }
    : { width: 1280, height: 720 };
const VIDEO_SIZE = IS_MOBILE
  ? { width: 720, height: 1280 }
  : IS_TABLET
    ? { width: 960, height: 720 }
    : { width: 1280, height: 720 };
const DEVICE_SCALE_FACTOR = 1;

function loadManifest(): AudioManifest {
  if (!fs.existsSync(AUDIO_MANIFEST_PATH)) {
    throw new Error(
      `Missing audio manifest at ${AUDIO_MANIFEST_PATH}. Run: npx tsx scripts/generate-tutorial-audio.mjs`,
    );
  }
  return JSON.parse(fs.readFileSync(AUDIO_MANIFEST_PATH, "utf8")) as AudioManifest;
}

test.describe(`Daraven UX Tutorial (${MODE})`, () => {
  test(`records full 8-chapter narrated tutorial in ${MODE} format`, async ({ browser }) => {
    test.setTimeout(900_000); // 15 min ceiling for ~6 min recording + muxing
    const manifest = loadManifest();
    fs.mkdirSync(PUBLIC_VIDEO_DIR, { recursive: true });
    fs.mkdirSync(RAW_VIDEO_DIR, { recursive: true });

    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: DEVICE_SCALE_FACTOR,
      isMobile: IS_MOBILE,
      hasTouch: IS_MOBILE || IS_TABLET,
      colorScheme: "light",
      serviceWorkers: "block",
      recordVideo: {
        dir: RAW_VIDEO_DIR,
        size: VIDEO_SIZE,
      },
    });
    await enableLocalPreviewMode(context);
    await installTutorialOverlay(context, { isMobile: IS_MOBILE });

    const page = await context.newPage();
    const errors = installPageErrorTracker(page);
    const video = page.video();

    const recordingStartMs = Date.now();
    const cues: CueRecord[] = [];
    const chapters: ChapterRecord[] = [];
    const seenChapters = new Set<string>();

    const startBeat = async (
      beatId: string,
      opts?: { placement?: OverlayPlacement },
    ): Promise<{ endAtMs: number; durationMs: number }> => {
      const def = TUTORIAL_BEATS.find((b) => b.id === beatId);
      const audio = manifest.beats[beatId];
      if (!def || !audio) {
        throw new Error(`Missing beat definition or audio for "${beatId}"`);
      }
      const ch = getChapterForId(def.chapterId);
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

      await setOverlayBeat(page, {
        chapterNumber: ch.number,
        chapterTitle: ch.title,
        caption: def.caption,
        placement: opts?.placement ?? "bottom",
      });

      return { endAtMs: Date.now() + audio.durationMs, durationMs: audio.durationMs };
    };

    const waitBeatEnd = async (handle: { endAtMs: number }, tailMs = 600) => {
      const remaining = handle.endAtMs - Date.now();
      if (remaining > 0) await page.waitForTimeout(remaining);
      if (tailMs > 0) await page.waitForTimeout(tailMs);
    };

    // ------------------------------------------------------------------
    // CHAPTER 1: Welcome & Fresh Signup
    // ------------------------------------------------------------------
    await test.step("Chapter 1: Welcome & Signup", async () => {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      const b1 = await startBeat("c1_welcome");
      await pause(page, 1800);
      await smoothScrollTo(page, 680, 14);
      await pause(page, 2200);
      await smoothScrollTo(page, 1450, 14);
      await waitBeatEnd(b1, 500);

      await navigateInApp(page, "/pricing");
      await waitForAppIdle(page);
      const b2 = await startBeat("c1_pricing");
      await pause(page, 2000);
      await smoothScrollTo(page, 560, 12);
      await pause(page, 2200);
      await smoothScrollTo(page, 0, 10);
      await waitBeatEnd(b2, 500);

      await page.goto("/auth?mode=signup", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      const b3 = await startBeat("c1_signup");
      const nameInput = page.locator('input[placeholder="Enter your full name"]');
      if (await nameInput.isVisible({ timeout: 6_000 }).catch(() => false)) {
        await cueFill(page, nameInput, "Marco Villanueva", { delayMs: 36 });
        await cueFill(page, page.locator('input[type="email"]'), "owner@roastery.ph", {
          delayMs: 32,
        });
        await cueFill(page, page.locator('input[type="password"]'), "Daraven2026!", {
          delayMs: 28,
        });
      }
      const submitBtn = page.locator('form button[type="submit"]').first();
      if (await submitBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await cueClick(page, submitBtn, 500, 450);
      } else {
        await cueClick(
          page,
          page.getByRole("button", { name: /Open preview shop setup/i }).first(),
          500,
          450,
        );
      }
      await page.waitForURL(/\/setup|\/onboarding/, { timeout: 15_000 }).catch(() => {});
      await waitForAppIdle(page);
      await waitBeatEnd(b3, 450);
    });

    // ------------------------------------------------------------------
    // CHAPTER 2: Shop Setup & 3-Slide Tour
    // ------------------------------------------------------------------
    await test.step("Chapter 2: Shop Setup & Tour", async () => {
      if (!page.url().includes("/setup")) {
        await page.goto("/setup", { waitUntil: "domcontentloaded" });
        await waitForAppIdle(page);
      }

      const b1 = await startBeat("c2_setup1");
      const cafeBtn = page.getByRole("button", { name: /Food or cafe/i }).first();
      if (await cafeBtn.isVisible({ timeout: 6_000 }).catch(() => false)) {
        await cueClick(page, cafeBtn, 500, 400);
      }
      const shopNameInput = page.locator("#setup-shop-name");
      if (await shopNameInput.isVisible().catch(() => false)) {
        await cueFill(page, shopNameInput, "Daraven Roastery & Cafe", { delayMs: 34 });
      }
      const nextBtn = page.getByRole("button", { name: /^Next$/i }).first();
      if (await nextBtn.isVisible().catch(() => false)) {
        await cueClick(page, nextBtn, 450, 400);
      }
      await waitBeatEnd(b1, 450);

      const b2 = await startBeat("c2_setup2");
      const countrySelect = page.locator("#setup-country");
      if (await countrySelect.isVisible({ timeout: 6_000 }).catch(() => false)) {
        await countrySelect.selectOption("PH").catch(() => {});
        await pause(page, 650);
      }
      const cityInput = page.locator("#setup-city");
      if (await cityInput.isVisible().catch(() => false)) {
        await cueFill(page, cityInput, "Makati City", { delayMs: 36 });
      }
      const vatBtn = page.getByRole("button", { name: /VAT-registered/i }).first();
      if (await vatBtn.isVisible().catch(() => false)) {
        await cueClick(page, vatBtn, 450, 400);
      }
      const finishBtn = page.getByRole("button", { name: /Finish setup/i }).first();
      if (await finishBtn.isVisible().catch(() => false)) {
        await cueClick(page, finishBtn, 500, 400);
      }
      await page.waitForURL(/\/tour|\/dashboard/, { timeout: 15_000 }).catch(() => {});
      await waitForAppIdle(page);
      await waitBeatEnd(b2, 450);

      if (!page.url().includes("/tour")) {
        await navigateInApp(page, "/tour");
      }
      const b3 = await startBeat("c2_tour");
      for (let slide = 0; slide < 2; slide++) {
        await pause(page, 2200);
        const slideNext = page.getByRole("button", { name: /^Next$/i }).first();
        if (await slideNext.isVisible().catch(() => false)) {
          await cueClick(page, slideNext, 450, 400);
        }
      }
      await pause(page, 1800);
      const goBtn = page.getByRole("button", { name: /Go to my shop/i }).first();
      if (await goBtn.isVisible().catch(() => false)) {
        await cueClick(page, goBtn, 500, 400);
      }
      await page.waitForURL(/\/dashboard/, { timeout: 15_000 }).catch(() => {});
      await waitBeatEnd(b3, 450);
    });

    // Seed rich Daraven Roastery & Cafe operational data for Chapters 3–8
    await seedDemoWorkspace(page);

    // ------------------------------------------------------------------
    // CHAPTER 3: Dashboard & Catalog
    // ------------------------------------------------------------------
    await test.step("Chapter 3: Dashboard & Catalog", async () => {
      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      await clearDemoOverlays(page);
      await expect(page.locator("body")).toContainText("Daraven Roastery & Cafe");

      const b1 = await startBeat("c3_dashboard");
      await pause(page, 2400);
      await smoothScrollTo(page, 480, 12);
      await pause(page, 2200);
      await smoothScrollTo(page, 0, 10);
      await waitBeatEnd(b1, 500);

      await navigateInApp(page, "/stock");
      await expect(page.locator("body")).toContainText("Spanish Oat Latte");
      const b2 = await startBeat("c3_stock");
      await pause(page, 2200);
      await smoothScrollTo(page, 480, 12);
      await pause(page, 2200);
      await smoothScrollTo(page, 0, 10);
      await waitBeatEnd(b2, 500);

      await navigateInApp(page, "/recipes");
      await expect(page.locator("body")).toContainText("Specialty Latte & Croissant");
      const b3 = await startBeat("c3_recipes");
      await pause(page, 2000);
      await smoothScrollTo(page, 420, 12);
      await pause(page, 2000);
      await smoothScrollTo(page, 0, 10);
      await waitBeatEnd(b3, 500);

      await navigateInApp(page, "/barcode-generator");
      const b4 = await startBeat("c3_barcodes");
      await pause(page, 1800);
      await smoothScrollTo(page, 420, 12);
      await pause(page, 1800);
      await waitBeatEnd(b4, 500);

      await navigateInApp(page, "/purchase-orders");
      await expect(page.locator("body")).toContainText("PO-2026-0142");
      const b5 = await startBeat("c3_po");
      await pause(page, 2000);
      await smoothScrollTo(page, 400, 12);
      await waitBeatEnd(b5, 500);
    });

    // ------------------------------------------------------------------
    // CHAPTER 4: Team & Employee IDs
    // ------------------------------------------------------------------
    await test.step("Chapter 4: Team & Employee IDs", async () => {
      await navigateInApp(page, "/employees");
      await expect(page.locator("body")).toContainText("EMP-0001");
      await expect(page.locator("body")).toContainText("Ana Cruz");

      const b1 = await startBeat("c4_employees");
      await pause(page, 2400);
      await smoothScrollTo(page, 380, 12);
      await pause(page, 2200);
      await smoothScrollTo(page, 0, 10);
      await waitBeatEnd(b1, 500);

      const b2 = await startBeat("c4_badges");
      const badgeBtn = page.getByRole("button", { name: /badge|barcode|print/i }).first();
      if (await badgeBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await cueClick(page, badgeBtn, 500, 600);
        await pause(page, 3600);
        const closeBtn = page.getByRole("button", { name: /close/i }).first();
        if (await closeBtn.isVisible().catch(() => false)) {
          await cueClick(page, closeBtn, 400, 300);
        } else {
          await page.keyboard.press("Escape").catch(() => {});
        }
      } else {
        await smoothScrollTo(page, 500, 12);
        await pause(page, 2200);
      }
      await waitBeatEnd(b2, 500);
    });

    // ------------------------------------------------------------------
    // CHAPTER 5: Staff Login, Time-in Scanner & Attendance
    // ------------------------------------------------------------------
    await test.step("Chapter 5: Staff Login & Time Clock", async () => {
      await signOutPreviewSession(page);
      await page.goto("/auth/staff", { waitUntil: "domcontentloaded" });
      await waitForAppIdle(page);
      await expect(page.locator("#staff-login-email")).toBeVisible();

      const b1 = await startBeat("c5_staff_login");
      await cueFill(page, page.locator("#staff-login-email"), DEMO_STAFF_PINS.ana.email, {
        delayMs: 36,
      });
      await cueFill(page, page.locator("#staff-login-pin"), DEMO_STAFF_PINS.ana.pin, {
        delayMs: 120,
      });
      await cueClick(page, page.getByRole("button", { name: /Open my workspace/i }), 500, 400);
      await page.waitForURL(/\/time-clock/, { timeout: 15_000 });
      await waitForAppIdle(page);
      await waitBeatEnd(b1, 450);

      const b2 = await startBeat("c5_timeclock_open");
      const idInput = page.locator("#time-clock-employee-id");
      await expect(idInput).toBeVisible();
      await pause(page, 2400);
      await waitBeatEnd(b2, 450);

      const b3 = await startBeat("c5_timeclock_scan");
      await cueFill(page, idInput, DEMO_STAFF_PINS.ana.code, { delayMs: 85 });
      await cueClick(page, page.getByRole("button", { name: /Time in \/ out/i }), 500, 500);
      await expect(page.locator("body")).toContainText(/Ana Cruz/i);
      await pause(page, 2400);
      await waitBeatEnd(b3, 500);

      await restoreOwnerPreviewSession(page);
      await navigateInApp(page, "/attendance");
      await expect(page.locator("body")).toContainText("Ana Cruz");
      const b4 = await startBeat("c5_attendance");
      await pause(page, 2200);
      await smoothScrollTo(page, 480, 12);
      await pause(page, 2000);
      await smoothScrollTo(page, 0, 10);
      await waitBeatEnd(b4, 500);
    });

    // ------------------------------------------------------------------
    // CHAPTER 6: Daily POS Checkout & VAT Receipt
    // ------------------------------------------------------------------
    await test.step("Chapter 6: Daily POS Checkout", async () => {
      await navigateInApp(page, "/pos");
      await pause(page, 1200);

      const b1 = await startBeat("c6_pos_open", { placement: IS_MOBILE ? "high" : "bottom" });
      const openingCashInput = page.getByLabel(/Opening drawer cash/i);
      if (await openingCashInput.isVisible({ timeout: 2_500 }).catch(() => false)) {
        await cueFill(page, openingCashInput, "1000", { delayMs: 80 });
        const openTillBtn = page.getByRole("button", { name: /Open till/i });
        if (await openTillBtn.isVisible().catch(() => false)) {
          await cueClick(page, openTillBtn, 450, 500);
        }
      }
      await waitBeatEnd(b1, 450);

      const b2 = await startBeat("c6_pos_cart", { placement: "high" });
      const addPosItem = async (itemName: string) => {
        const cardBtn = page.getByRole("button", { name: new RegExp(itemName, "i") }).first();
        await cueClick(page, cardBtn, 420, 420);
      };
      await addPosItem("Spanish Oat Latte");
      await addPosItem("Butter Croissant");
      await addPosItem("Sea Salt Cold Brew");
      await waitBeatEnd(b2, 450);

      const b3 = await startBeat("c6_pos_charge", { placement: IS_MOBILE ? "high" : "bottom" });
      const continueBtn = page.locator("button:visible", { hasText: /^Continue/i }).first();
      await expect(continueBtn).toBeVisible({ timeout: 10_000 });
      await cueClick(page, continueBtn, 500, 700);
      await pause(page, 900);

      const completeBtn = page.locator("button:visible", { hasText: /Complete sale/i }).first();
      await expect(completeBtn).toBeVisible({ timeout: 10_000 });
      await cueClick(page, completeBtn, 600, 700);
      await waitBeatEnd(b3, 450);

      const b4 = await startBeat("c6_pos_receipt");
      const newSaleBtn = page.getByRole("button", { name: /New sale/i });
      await expect(newSaleBtn).toBeVisible({ timeout: 10_000 });
      await smoothScrollTo(page, 420, 10);
      await pause(page, 2400);
      await smoothScrollTo(page, 0, 10);
      await waitBeatEnd(b4, 450);
      await cueClick(page, newSaleBtn, 400, 400);
    });

    // ------------------------------------------------------------------
    // CHAPTER 7: Sales & Daily Close
    // ------------------------------------------------------------------
    await test.step("Chapter 7: Sales & Daily Close", async () => {
      await navigateInApp(page, "/sales");
      await expect(page.locator("body")).toContainText("SI-000415");
      await expect(page.locator("body")).toContainText("₱500");

      const b1 = await startBeat("c7_sales");
      await pause(page, 2000);
      const allDatesBtn = page.getByRole("button", { name: /^All dates$/i });
      if (await allDatesBtn.isVisible().catch(() => false)) {
        await cueClick(page, allDatesBtn, 450, 600);
      }
      await smoothScrollTo(page, 380, 12);
      await waitBeatEnd(b1, 500);

      await navigateInApp(page, "/daily-close");
      await expect(page.getByRole("heading", { name: /Daily close & audit/i })).toBeVisible();
      const b2 = await startBeat("c7_daily_close");
      await pause(page, 2200);
      await smoothScrollTo(page, 480, 12);
      await pause(page, 2000);
      await smoothScrollTo(page, 0, 10);
      await waitBeatEnd(b2, 500);
    });

    // ------------------------------------------------------------------
    // CHAPTER 8: Money, Invoices, Expenses, Tax Hub & Reports
    // ------------------------------------------------------------------
    await test.step("Chapter 8: Money, Tax & Reports", async () => {
      await navigateInApp(page, "/money");
      await expect(page.locator("body")).toContainText(
        /Store Cash Vault|GCash Merchant Wallet|Money/i,
      );
      const b1 = await startBeat("c8_money");
      await pause(page, 2400);
      await smoothScrollTo(page, 500, 12);
      await pause(page, 2000);
      await smoothScrollTo(page, 0, 10);
      await waitBeatEnd(b1, 500);

      await navigateInApp(page, "/invoices");
      await expect(page.locator("body")).toContainText("INV-2026-0088");
      const b2 = await startBeat("c8_invoices");
      await pause(page, 2200);
      await smoothScrollTo(page, 380, 12);
      await waitBeatEnd(b2, 500);

      await navigateInApp(page, "/expenses");
      await expect(page.locator("body")).toContainText("Salcedo Storefront Rent");
      const b3 = await startBeat("c8_expenses");
      await pause(page, 2200);
      await smoothScrollTo(page, 360, 12);
      await waitBeatEnd(b3, 500);

      await navigateInApp(page, "/tax");
      const b4 = await startBeat("c8_tax");
      await pause(page, 2200);
      await smoothScrollTo(page, 480, 12);
      await waitBeatEnd(b4, 500);

      await navigateInApp(page, "/reports");
      const b5 = await startBeat("c8_reports");
      await pause(page, 2200);
      await smoothScrollTo(page, 500, 12);
      await waitBeatEnd(b5, 500);

      await navigateInApp(page, "/dashboard");
      await smoothScrollTo(page, 0, 10);
      const b6 = await startBeat("c8_outro");
      await waitBeatEnd(b6, 1200);
    });

    await context.close();

    if (!video) {
      throw new Error("Playwright video handle was not initialized.");
    }
    const rawWebmPath = await video.path();

    // Mux recorded silent WebM with studio neural narration clips into MP4 + WebM + VTT + chapters
    const result = muxTutorialMedia({
      mode: MODE,
      rawWebmPath,
      cues,
      chapters,
      outputDir: PUBLIC_VIDEO_DIR,
      targetSize: VIDEO_SIZE,
    });

    try {
      fs.unlinkSync(rawWebmPath);
    } catch {
      // ignore cleanup failure
    }

    console.log(
      `[${MODE}] Exported MP4 (${result.outMp4}), WebM (${result.outWebm}), duration ${result.durationSec.toFixed(1)}s`,
    );

    expect(fs.existsSync(result.outMp4)).toBe(true);
    expect(fs.existsSync(result.outWebm)).toBe(true);
    expect(
      errors.pageErrors,
      `Uncaught page errors during ${MODE} tutorial:\n${errors.pageErrors.join("\n")}`,
    ).toEqual([]);
  });
});
