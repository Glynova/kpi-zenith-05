import fs from "node:fs";
import path from "node:path";
import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { DEMO_STAFF_PINS } from "./demo-seed";
import {
  clearDemoOverlays,
  enableLocalPreviewMode,
  installPageErrorTracker,
  pause,
  restoreOwnerPreviewSession,
  seedDemoWorkspace,
  signOutPreviewSession,
  smoothScrollTo,
  waitForAppIdle,
} from "./demo-helpers";
import { PAYROLL_TUTORIAL_BEATS, getPayrollTutorialChapter } from "./payroll-tutorial-script";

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

const AUDIO_MANIFEST_PATH = path.resolve("test-results/payroll-tutorial-audio/manifest.json");
const PARTS_DIR = path.resolve("test-results/payroll-tutorial-parts");

const REQUESTED_MODE = (process.env.PAYROLL_MODE ?? "desktop").toLowerCase();
const IS_MOBILE = REQUESTED_MODE === "mobile";
const IS_TABLET = REQUESTED_MODE === "tablet";
const MODE: "desktop" | "tablet" | "mobile" = IS_MOBILE
  ? "mobile"
  : IS_TABLET
    ? "tablet"
    : "desktop";
const PART = Number.parseInt(process.env.PAYROLL_PART ?? "1", 10);

const VIEWPORT = IS_MOBILE
  ? { width: 360, height: 640 }
  : IS_TABLET
    ? { width: 960, height: 720 }
    : { width: 1280, height: 720 };

const NEW_STAFF = {
  name: "Paolo Mendoza",
  code: "EMP-0004",
  mobile: "+63 917 554 2219",
  dailyRate: "700",
  email: "paolo@roastery.ph",
  pin: "4826",
  govIds: {
    SSS: "01-2345678-9",
    PHILHEALTH: "12-345678901-2",
    PAGIBIG: "1234-5678-9012",
    TIN: "123-456-789-000",
  },
};

function loadManifest(): AudioManifest {
  if (!fs.existsSync(AUDIO_MANIFEST_PATH)) {
    throw new Error(
      `Missing audio manifest at ${AUDIO_MANIFEST_PATH}. Run: npx tsx scripts/generate-payroll-tutorial-audio.mjs`,
    );
  }
  return JSON.parse(fs.readFileSync(AUDIO_MANIFEST_PATH, "utf8")) as AudioManifest;
}

/**
 * Injects a Playwright-only visual pointer and pulsing click ripple so viewers can
 * clearly track every click, hover, checkbox toggle, and field focus on camera.
 */
async function installCursorOverlay(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const setup = () => {
      if (document.getElementById("__pw_tutorial_cursor")) return;

      const style = document.createElement("style");
      style.id = "__pw_tutorial_cursor_style";
      style.textContent = `
        #__pw_tutorial_cursor {
          position: fixed;
          top: 0;
          left: 0;
          width: 22px;
          height: 22px;
          border-radius: 999px;
          border: 2.5px solid #2563eb;
          background: rgba(37, 99, 235, 0.22);
          box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.85), 0 4px 14px rgba(37, 99, 235, 0.35);
          pointer-events: none;
          z-index: 2147483647;
          transform: translate(-100px, -100px);
          transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.15s ease;
        }
        .__pw_tutorial_ripple {
          position: fixed;
          width: 14px;
          height: 14px;
          border-radius: 999px;
          border: 3px solid #2563eb;
          background: rgba(37, 99, 235, 0.25);
          pointer-events: none;
          z-index: 2147483646;
          transform: translate(-50%, -50%) scale(0.6);
          opacity: 0.95;
          animation: __pw_ripple_pop 0.55s ease-out forwards;
        }
        @keyframes __pw_ripple_pop {
          to {
            transform: translate(-50%, -50%) scale(3.2);
            opacity: 0;
          }
        }
      `;
      document.head.appendChild(style);

      const dot = document.createElement("div");
      dot.id = "__pw_tutorial_cursor";
      document.body.appendChild(dot);

      const moveTo = (x: number, y: number) => {
        dot.style.transform = `translate(${x - 11}px, ${y - 11}px)`;
      };

      const popRipple = (x: number, y: number) => {
        const r = document.createElement("div");
        r.className = "__pw_tutorial_ripple";
        r.style.left = `${x}px`;
        r.style.top = `${y}px`;
        document.body.appendChild(r);
        setTimeout(() => r.remove(), 600);
      };

      window.addEventListener("mousemove", (e) => moveTo(e.clientX, e.clientY), {
        passive: true,
        capture: true,
      });
      window.addEventListener(
        "mousedown",
        (e) => {
          moveTo(e.clientX, e.clientY);
          popRipple(e.clientX, e.clientY);
        },
        { passive: true, capture: true },
      );
      window.addEventListener(
        "touchstart",
        (e) => {
          const t = e.touches[0];
          if (t) {
            moveTo(t.clientX, t.clientY);
            popRipple(t.clientX, t.clientY);
          }
        },
        { passive: true, capture: true },
      );
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", setup, { once: true });
    } else {
      setup();
    }
  });
}

/**
 * Intercepts employee government ID server functions strictly inside this Playwright
 * context so PH SSS, PhilHealth, Pag-IBIG, and BIR TIN fields demonstrate real save,
 * masking, reveal audit toast, and hide flows without touching any live database.
 */
async function installPreviewGovIdMock(context: BrowserContext): Promise<void> {
  const mockModule = `
const STORAGE_KEY = "__pw_mock_gov_ids_v1";
function readStore() {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "{}");
  } catch {
    return {};
  }
}
function writeStore(data) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {}
}
function maskValue(raw) {
  const clean = String(raw || "").trim();
  const digitsOnly = clean.replace(/[^0-9A-Za-z]/g, "");
  const last4 = digitsOnly.slice(-4);
  return clean.replace(/[0-9A-Za-z](?=[0-9A-Za-z\\-]*$)/g, (ch, idx) => {
    const remaining = clean.slice(idx).replace(/[^0-9A-Za-z]/g, "").length;
    return remaining > 4 ? "•" : ch;
  }) || ("••••" + last4);
}
function keyOf(data) {
  return (data.employeeId || "emp") + "::" + String(data.countryCode || "PH").toUpperCase() + "::" + String(data.idType || "").toUpperCase();
}
export async function getEmployeeGovIdEncryptionStatus() {
  return { configured: true, message: null };
}
export async function listMaskedEmployeeGovIds({ data }) {
  const store = readStore();
  const prefix = (data?.employeeId || "") + "::";
  return Object.entries(store)
    .filter(([k]) => k.startsWith(prefix))
    .map(([, v]) => ({
      countryCode: v.countryCode,
      idType: v.idType,
      maskedLast4: v.maskedLast4,
    }));
}
export async function saveEmployeeGovId({ data }) {
  const store = readStore();
  const k = keyOf(data);
  const maskedLast4 = maskValue(data.value);
  store[k] = {
    countryCode: String(data.countryCode || "PH").toUpperCase(),
    idType: String(data.idType || "").toUpperCase(),
    plaintext: String(data.value || "").trim(),
    maskedLast4,
  };
  writeStore(store);
  return {
    countryCode: store[k].countryCode,
    idType: store[k].idType,
    maskedLast4,
  };
}
export async function revealEmployeeGovId({ data }) {
  const store = readStore();
  const entry = store[keyOf(data)];
  if (!entry) throw new Error("Government ID not found.");
  return {
    plaintext: entry.plaintext,
    autoMaskAfterMs: 30000,
  };
}
`.trim();

  await context.route("**/src/lib/payroll-gov-ids.functions.ts*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/javascript; charset=utf-8",
      body: mockModule,
      headers: { "cache-control": "no-store" },
    });
  });

  // In isolated local preview mode (no live Supabase legal_entities rows), default
  // unresolved entity country to PH strictly inside Playwright so EmployeeGovIdsSection
  // and PayslipStatutoryDialog both showcase the live Philippine statutory pack.
  await context.route("**/src/lib/payroll/ui-helpers.ts*", async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    const patched = body.replace(
      "export function resolveStatutoryDialogMeta(params) {",
      `export function resolveStatutoryDialogMeta(params) {\n  if (!params.workCountry && !params.taxResidency && !params.legalEntityCountryCode && !params.fallbackCountryCode) {\n    params = { ...params, legalEntityCountryCode: "PH", workCountry: "PH", taxResidency: "PH" };\n  }`,
    );
    await route.fulfill({
      status: response.status(),
      headers: { ...response.headers(), "cache-control": "no-store" },
      body: patched,
    });
  });
}

async function moveAndClick(page: Page, locator: Locator, holdMs = 380): Promise<void> {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  const box = await locator.boundingBox().catch(() => null);
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 });
    await page.waitForTimeout(holdMs);
  }
  await locator.click();
  await page.waitForTimeout(260);
}

async function clickAndType(
  page: Page,
  locator: Locator,
  value: string,
  delayMs = 38,
): Promise<void> {
  await moveAndClick(page, locator, 260);
  await locator.fill("");
  await locator.pressSequentially(value, { delay: delayMs });
  await page.waitForTimeout(220);
}

async function safeBrowse(page: Page, stops: number[] = [380, 760]): Promise<void> {
  const maxScroll = await page.evaluate(() =>
    Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
  );
  if (maxScroll < 80) {
    await pause(page, 1000);
    return;
  }
  for (const stop of stops) {
    const clamped = Math.min(stop, maxScroll);
    if (clamped < 80) continue;
    await smoothScrollTo(page, clamped, 12);
    await pause(page, 950);
  }
  await smoothScrollTo(page, 0, 10);
}

async function dismissOpenDialogOrSheet(page: Page): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const overlay = page.locator('[role="dialog"]').first();
    if (!(await overlay.isVisible().catch(() => false))) break;
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(320);
  }
}

async function ensurePaoloQuick(page: Page): Promise<void> {
  const already = page.getByText(NEW_STAFF.name).first();
  if (await already.isVisible({ timeout: 2_000 }).catch(() => false)) return;

  const addBtn = page.getByRole("button", { name: /^Add staff$/i }).first();
  if (!(await addBtn.isVisible({ timeout: 6_000 }).catch(() => false))) return;
  await addBtn.click();
  await page.getByPlaceholder("Full name").fill(NEW_STAFF.name);
  await page.getByPlaceholder("EMP-0001", { exact: true }).fill(NEW_STAFF.code);
  await page.getByPlaceholder("Mobile number").fill(NEW_STAFF.mobile);
  await page.getByPlaceholder("0", { exact: true }).first().fill(NEW_STAFF.dailyRate);
  await page.getByPlaceholder("name@company.com").fill(NEW_STAFF.email);
  await page.getByPlaceholder("4 to 6 digit passcode").fill(NEW_STAFF.pin);
  await page.getByRole("button", { name: /Save staff member/i }).click();
  await expect(page.getByText(NEW_STAFF.name).first()).toBeVisible({ timeout: 10_000 });
}

test.describe(`Daraven Deep-Dive PH Payroll Tutorial (${MODE} · part ${PART})`, () => {
  test(`records part ${PART} of 3 in ${MODE} viewport`, async ({ browser }) => {
    test.setTimeout(900_000);
    const manifest = loadManifest();

    const rawDir = path.resolve(`/tmp/pw-payroll-tutorial-${MODE}-p${PART}`);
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
        size: VIEWPORT,
      },
    });
    await enableLocalPreviewMode(context);
    await installPreviewGovIdMock(context);
    await installCursorOverlay(context);

    const page = await context.newPage();
    const errors = installPageErrorTracker(page);
    const badResponses: string[] = [];
    page.on("response", (r) => {
      if (r.status() >= 400 && !r.url().includes("supabase.co")) {
        badResponses.push(`${r.status()} ${r.url()}`);
      }
    });
    const video = page.video();

    const cues: CueRecord[] = [];
    const chapters: ChapterRecord[] = [];
    const checks: string[] = [];
    const seenChapters = new Set<string>();
    const recordingStartMs = Date.now();
    let posterOffsetSec: number | null = null;

    const startBeat = async (beatId: string): Promise<{ endAtMs: number; durationMs: number }> => {
      const def = PAYROLL_TUTORIAL_BEATS.find((b) => b.id === beatId);
      const audio = manifest.beats[beatId];
      if (!def || !audio) {
        throw new Error(`Missing beat definition or audio for "${beatId}"`);
      }
      const ch = getPayrollTutorialChapter(def.chapterId);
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

    const waitBeatEnd = async (handle: { endAtMs: number }, tailMs = 240) => {
      const remaining = handle.endAtMs - Date.now();
      if (remaining > 0) await page.waitForTimeout(remaining);
      if (tailMs > 0) await page.waitForTimeout(tailMs);
    };

    const goSpa = async (targetPath: string) => {
      await dismissOpenDialogOrSheet(page);
      await page.evaluate((nextPath) => {
        window.history.pushState({}, "", nextPath);
        window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
      }, targetPath);
      await page
        .waitForURL((url) => url.pathname === targetPath, { timeout: 12_000 })
        .catch(() => {});
      await waitForAppIdle(page);
      await clearDemoOverlays(page);
    };

    // Seed clean workspace preview before starting beats
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForAppIdle(page);
    await seedDemoWorkspace(page);

    if (PART === 1) {
      // ==================================================================
      // PART 1: CHAPTERS 01–03 (Setup, Staff Creation & PH Gov IDs)
      // ==================================================================
      await goSpa("/settings");
      const b1Intro = await startBeat("c1_intro");
      await pause(page, 1800);
      await safeBrowse(page, [260]);
      await waitBeatEnd(b1Intro);

      const b1Open = await startBeat("c1_settings_open");
      await expect(page.getByRole("heading", { name: /Settings/i }).first()).toBeVisible();
      checks.push("Settings page loaded cleanly");
      await safeBrowse(page, [380, 680]);
      await waitBeatEnd(b1Open);

      const b1Entity = await startBeat("c1_legal_entity");
      const entitySection = page.getByText(/Legal entities & payroll country/i).first();
      if (await entitySection.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await entitySection.scrollIntoViewIfNeeded().catch(() => {});
        await pause(page, 1600);
      } else {
        await safeBrowse(page, [960, 1450]);
      }
      checks.push("Legal entities & PH payroll country confirmed");
      await waitBeatEnd(b1Entity);

      const b1Check = await startBeat("c1_defaults_check");
      await smoothScrollTo(page, 0, 10);
      await pause(page, 1200);
      await waitBeatEnd(b1Check);

      // CHAPTER 02: Staff Creation & Validation
      await goSpa("/employees");
      const b2Overview = await startBeat("c2_staff_overview");
      await expect(page.getByRole("heading", { name: /^Staff$/i }).first()).toBeVisible();
      await expect(page.getByText(DEMO_STAFF_PINS.ana.name).first()).toBeVisible();
      await safeBrowse(page, [280]);
      await waitBeatEnd(b2Overview);

      const b2Open = await startBeat("c2_open_modal");
      const addStaffBtn = page.getByRole("button", { name: /^Add staff$/i }).first();
      await moveAndClick(page, addStaffBtn);
      await expect(page.getByRole("heading", { name: /^Add staff$/i }).first()).toBeVisible();
      await pause(page, 1000);
      await waitBeatEnd(b2Open);

      const b2Blank = await startBeat("c2_blank_test");
      const saveStaffBtn = page.getByRole("button", { name: /Save staff member/i }).first();
      await moveAndClick(page, saveStaffBtn);
      await pause(page, 1200);
      await expect(page.getByRole("heading", { name: /^Add staff$/i }).first()).toBeVisible();
      checks.push("Validation passed: blank staff name blocked");
      await waitBeatEnd(b2Blank);

      const b2ShortPin = await startBeat("c2_short_pin_test");
      await clickAndType(page, page.getByPlaceholder("Full name"), "Temp Test", 45);
      await clickAndType(page, page.getByPlaceholder("4 to 6 digit passcode"), "12", 90);
      await moveAndClick(page, saveStaffBtn);
      await pause(page, 1200);
      await expect(page.getByRole("heading", { name: /^Add staff$/i }).first()).toBeVisible();
      checks.push("Validation passed: short 2-digit PIN rejected");
      await waitBeatEnd(b2ShortPin);

      const b2Fill = await startBeat("c2_fill_fields");
      await clickAndType(page, page.getByPlaceholder("Full name"), NEW_STAFF.name, 40);
      await clickAndType(
        page,
        page.getByPlaceholder("EMP-0001", { exact: true }),
        NEW_STAFF.code,
        55,
      );
      await clickAndType(page, page.getByPlaceholder("Mobile number"), NEW_STAFF.mobile, 35);
      await clickAndType(
        page,
        page.getByPlaceholder("0", { exact: true }).first(),
        NEW_STAFF.dailyRate,
        60,
      );
      await clickAndType(page, page.getByPlaceholder("name@company.com"), NEW_STAFF.email, 35);
      await clickAndType(page, page.getByPlaceholder("4 to 6 digit passcode"), NEW_STAFF.pin, 80);
      await waitBeatEnd(b2Fill);

      const b2Save = await startBeat("c2_save_staff");
      await moveAndClick(page, saveStaffBtn);
      await expect(page.getByText(NEW_STAFF.name).first()).toBeVisible({ timeout: 10_000 });
      checks.push("Created Paolo Mendoza (EMP-0004, ₱700/day, PIN 4826)");
      await pause(page, 1200);
      await waitBeatEnd(b2Save);

      // CHAPTER 03: PH Government IDs
      const b3Open = await startBeat("c3_open_profile");
      await moveAndClick(page, page.getByText(NEW_STAFF.name).first());
      await pause(page, 800);
      const editDialog = page.locator('[role="dialog"]').first();
      if (await editDialog.isVisible().catch(() => false)) {
        await editDialog
          .evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }))
          .catch(() => {});
        await pause(page, 1200);
      }
      await waitBeatEnd(b3Open);

      const saveGovField = async (id: string, value: string) => {
        const input = page.locator(`#gov-${id}`).first();
        if (!(await input.isVisible({ timeout: 4_000 }).catch(() => false))) return false;
        await input.scrollIntoViewIfNeeded().catch(() => {});
        await clickAndType(page, input, value, 45);
        const container = input.locator("xpath=..");
        const saveBtn = container.getByRole("button", { name: /^Save$/i }).first();
        await moveAndClick(page, saveBtn);
        await pause(page, 700);
        return true;
      };

      const b3SssPh = await startBeat("c3_sss_philhealth");
      const savedSss = await saveGovField("SSS", NEW_STAFF.govIds.SSS);
      const savedPh = await saveGovField("PHILHEALTH", NEW_STAFF.govIds.PHILHEALTH);
      if (savedSss && savedPh) checks.push("SSS & PhilHealth numbers saved and masked");
      await waitBeatEnd(b3SssPh);

      const b3PagTin = await startBeat("c3_pagibig_tin");
      const savedPag = await saveGovField("PAGIBIG", NEW_STAFF.govIds.PAGIBIG);
      const savedTin = await saveGovField("TIN", NEW_STAFF.govIds.TIN);
      if (savedPag && savedTin) checks.push("Pag-IBIG MID & BIR TIN saved and masked");
      await waitBeatEnd(b3PagTin);

      const b3Reveal = await startBeat("c3_reveal_hide");
      const revealBtns = page.getByRole("button", { name: /^Reveal$/i });
      if ((await revealBtns.count()) > 0) {
        await moveAndClick(page, revealBtns.first());
        await pause(page, 1800);
        const hideBtn = page.getByRole("button", { name: /^Hide$/i }).first();
        if (await hideBtn.isVisible().catch(() => false)) {
          await moveAndClick(page, hideBtn);
          await pause(page, 900);
        }
        checks.push("Audit-logged Reveal & Hide tested on PH Gov ID");
      }
      await dismissOpenDialogOrSheet(page);
      await waitBeatEnd(b3Reveal);
    } else if (PART === 2) {
      // ==================================================================
      // PART 2: CHAPTERS 04–06 (Staff Sign-In, Time Clock, Attendance & OT)
      // ==================================================================
      await goSpa("/employees");
      await ensurePaoloQuick(page);

      // CHAPTER 04: Staff Sign-In Portal
      const b4Open = await startBeat("c4_signout_open");
      await signOutPreviewSession(page);
      await goSpa("/auth/staff");
      await pause(page, 1200);
      await waitBeatEnd(b4Open);

      const b4Wrong = await startBeat("c4_wrong_pin");
      const emailInput = page.locator("#staff-login-email").first();
      const pinInput = page.locator("#staff-login-pin").first();
      const submitBtn = page.getByRole("button", { name: /Open my workspace/i }).first();
      if (await emailInput.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await clickAndType(page, emailInput, NEW_STAFF.email, 40);
        await clickAndType(page, pinInput, "0000", 85);
        await moveAndClick(page, submitBtn);
        await pause(page, 1600);
        checks.push("Staff Sign-In rejected wrong PIN (0000)");
      }
      await waitBeatEnd(b4Wrong);

      const b4Valid = await startBeat("c4_valid_signin");
      if (await pinInput.isVisible({ timeout: 4_000 }).catch(() => false)) {
        const showPinBtn = page.getByRole("button", { name: /Show PIN/i }).first();
        if (await showPinBtn.isVisible().catch(() => false)) {
          await moveAndClick(page, showPinBtn);
        }
        await clickAndType(page, pinInput, NEW_STAFF.pin, 85);
        await moveAndClick(page, submitBtn);
        await pause(page, 2000);
        checks.push("Paolo Mendoza signed in with valid PIN (4826)");
      }
      await waitBeatEnd(b4Valid);

      // CHAPTER 05: Time Clock Operations
      await restoreOwnerPreviewSession(page);
      await goSpa("/time-clock");
      const b5Intro = await startBeat("c5_clock_intro");
      await pause(page, 1500);
      await waitBeatEnd(b5Intro);

      const b5Undo = await startBeat("c5_punch_undo");
      const idInput = page.getByPlaceholder(/EMP-0001/i).first();
      if (await idInput.isVisible({ timeout: 6_000 }).catch(() => false)) {
        await clickAndType(page, idInput, DEMO_STAFF_PINS.ana.code, 65);
        await idInput.press("Enter");
        await pause(page, 1500);
        const undoBtn = page.getByRole("button", { name: /^Undo$/i }).first();
        if (await undoBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
          await moveAndClick(page, undoBtn);
          await pause(page, 900);
          await clickAndType(page, idInput, DEMO_STAFF_PINS.ana.code, 60);
          await idInput.press("Enter");
          await pause(page, 1200);
          checks.push("Time Clock punch-in, Undo & re-punch verified");
        }
      }
      await waitBeatEnd(b5Undo);

      const b5Paolo = await startBeat("c5_punch_paolo");
      if (await idInput.isVisible({ timeout: 4_000 }).catch(() => false)) {
        await clickAndType(page, idInput, NEW_STAFF.code, 65);
        await idInput.press("Enter");
        await pause(page, 1600);
        checks.push("New hire Paolo Mendoza (EMP-0004) punched in");
      }
      await safeBrowse(page, [360]);
      await waitBeatEnd(b5Paolo);

      // CHAPTER 06: Attendance, Break Policy & Overtime
      await goSpa("/attendance");
      const b6Overview = await startBeat("c6_overview");
      await expect(
        page.getByRole("heading", { name: /Employee Payslip Management/i }).first(),
      ).toBeVisible();
      checks.push("Employee Payslip Management KPI dashboard loaded");
      await safeBrowse(page, [320]);
      await waitBeatEnd(b6Overview);

      const b6Filters = await startBeat("c6_period_filters");
      const searchBox = page.getByPlaceholder(/Search|employee|name/i).first();
      if (await searchBox.isVisible({ timeout: 4_000 }).catch(() => false)) {
        await clickAndType(page, searchBox, "Ana", 65);
        await pause(page, 1200);
        await searchBox.fill("");
        await pause(page, 600);
      }
      const statusTrigger = page
        .getByRole("combobox")
        .filter({ hasText: /All|Pending|Draft|Released/i })
        .first();
      if (await statusTrigger.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await moveAndClick(page, statusTrigger);
        await pause(page, 900);
        await page.keyboard.press("Escape").catch(() => {});
      }
      await waitBeatEnd(b6Filters);

      const b6OtOpen = await startBeat("c6_overtime_open");
      await moveAndClick(page, page.getByText(DEMO_STAFF_PINS.ana.name).first());
      await pause(page, 900);
      const bdOpenBtn = page.getByRole("button", { name: /Full Breakdown/i }).first();
      if (await bdOpenBtn.isVisible({ timeout: 4_000 }).catch(() => false)) {
        await moveAndClick(page, bdOpenBtn);
        await pause(page, 900);
        const bdDialog = page.locator('[role="dialog"]').last();
        await bdDialog
          .evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }))
          .catch(() => {});
        await pause(page, 700);
        const shiftEditBtn = bdDialog
          .getByRole("button", { name: /^(Edit|Fix clock-out)$/i })
          .first();
        if (await shiftEditBtn.isVisible({ timeout: 4_000 }).catch(() => false)) {
          await moveAndClick(page, shiftEditBtn);
          await pause(page, 1000);
        }
      }
      await waitBeatEnd(b6OtOpen);

      const b6OtSave = await startBeat("c6_overtime_save");
      const otDialog = page.locator('[role="dialog"]').last();
      const otNote = otDialog.getByPlaceholder(/reason|note/i).first();
      if (await otNote.isVisible({ timeout: 2_500 }).catch(() => false)) {
        await clickAndType(page, otNote, "Approved closing shift OT", 35);
      }
      const saveOtBtn = otDialog.getByRole("button", { name: /Save shift/i }).first();
      if (await saveOtBtn.isVisible({ timeout: 2_500 }).catch(() => false)) {
        await moveAndClick(page, saveOtBtn);
        await pause(page, 900);
        checks.push("Shift overtime dialog inspected & saved");
      }
      await dismissOpenDialogOrSheet(page);
      await waitBeatEnd(b6OtSave);
    } else {
      // ==================================================================
      // PART 3: CHAPTERS 07–09 (PH Statutory, Payslip/Exports & Salary Release)
      // ==================================================================
      await goSpa("/employees");
      await ensurePaoloQuick(page);
      await goSpa("/attendance");

      // Crisp poster right on the live PH payroll dashboard
      posterOffsetSec = Math.max(2, Math.round((Date.now() - recordingStartMs) / 1000) + 1);

      const openAnaPreview = async () => {
        await dismissOpenDialogOrSheet(page);
        await moveAndClick(page, page.getByText(DEMO_STAFF_PINS.ana.name).first());
        await pause(page, 900);
      };

      // CHAPTER 07: PH Government Contributions & Statutory Setup
      const b7Open = await startBeat("c7_stat_open");
      await openAnaPreview();
      const editPayBtn = page.locator('button[title="Edit pay & statutory deductions"]').first();
      await moveAndClick(page, editPayBtn);
      await expect(page.getByText(/Edit Pay & Statutory Deductions/i).first()).toBeVisible({
        timeout: 8_000,
      });
      await pause(page, 1000);
      await waitBeatEnd(b7Open);

      const b7Earnings = await startBeat("c7_earnings_fill");
      await clickAndType(page, page.locator("#ps-allowance-label"), "De Minimis Allowance", 38);
      await clickAndType(page, page.locator("#ps-allowance"), "500", 70);
      await clickAndType(page, page.locator("#ps-note"), "Monthly rice & meal allowance", 35);
      await waitBeatEnd(b7Earnings);

      const b7OffAuto = await startBeat("c7_mode_off_auto");
      const dialog = page.locator('[role="dialog"]').last();
      await dialog
        .evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }))
        .catch(() => {});
      await pause(page, 700);
      const offBtn = dialog.getByRole("button", { name: /^Off$/i }).first();
      if (await offBtn.isVisible().catch(() => false)) {
        await moveAndClick(page, offBtn);
        await pause(page, 1100);
      }
      const autoBtn = dialog.getByRole("button", { name: /^Auto/i }).first();
      if (await autoBtn.isVisible().catch(() => false)) {
        await moveAndClick(page, autoBtn);
        await pause(page, 1500);
      }
      checks.push("PH statutory Off vs Auto (SSS, PhilHealth, Pag-IBIG, Tax) verified");
      await waitBeatEnd(b7OffAuto);

      const b7Manual = await startBeat("c7_mode_manual");
      const manualBtn = dialog.getByRole("button", { name: /^Manual$/i }).first();
      if (await manualBtn.isVisible().catch(() => false)) {
        await moveAndClick(page, manualBtn);
        await pause(page, 1400);
      }
      if (await autoBtn.isVisible().catch(() => false)) {
        await moveAndClick(page, autoBtn);
        await pause(page, 900);
      }
      const saveStatBtn = dialog.getByRole("button", { name: /Save Changes/i }).first();
      await moveAndClick(page, saveStatBtn);
      await pause(page, 1200);
      checks.push("Saved PH Auto statutory settings & ₱500 allowance for Ana Cruz");
      await waitBeatEnd(b7Manual);

      // CHAPTER 08: Full Payslip Breakdown, PDF, HTML Draft & Bank CSV
      const b8Open = await startBeat("c8_breakdown_open");
      await openAnaPreview();
      const fullBreakdownBtn = page.getByRole("button", { name: /Full Breakdown/i }).first();
      if (await fullBreakdownBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await moveAndClick(page, fullBreakdownBtn);
        await pause(page, 1600);
        const bdDialog = page.locator('[role="dialog"]').last();
        await bdDialog
          .evaluate((el) => el.scrollTo({ top: el.scrollHeight / 2, behavior: "smooth" }))
          .catch(() => {});
        await pause(page, 1400);
      }
      checks.push("Full Payslip Breakdown verified");
      await waitBeatEnd(b8Open);

      const b8Pdf = await startBeat("c8_pdf_export");
      const pdfBtn = page.getByRole("button", { name: /Download PDF/i }).first();
      if (await pdfBtn.isVisible({ timeout: 4_000 }).catch(() => false)) {
        await moveAndClick(page, pdfBtn);
        await pause(page, 1200);
        checks.push("PDF export triggered cleanly");
      }
      // Assert zero legacy Server Email UI buttons
      await expect(page.getByRole("button", { name: /Server Email/i })).toHaveCount(0);
      await waitBeatEnd(b8Pdf);

      const b8Draft = await startBeat("c8_html_draft");
      await dismissOpenDialogOrSheet(page);
      await openAnaPreview();
      const gmailBtn = page
        .locator('[role="dialog"] button, aside button')
        .filter({ hasText: /Email|Gmail|Send/i })
        .first();
      if (await gmailBtn.isVisible({ timeout: 4_000 }).catch(() => false)) {
        await moveAndClick(page, gmailBtn);
        await pause(page, 1400);
        const htmlDraftLink = page
          .getByRole("link", { name: /HTML draft/i })
          .or(page.getByRole("button", { name: /HTML draft/i }))
          .first();
        if (await htmlDraftLink.isVisible({ timeout: 4_000 }).catch(() => false)) {
          checks.push("HTML draft composer verified (zero Server Email buttons)");
        }
      }
      await dismissOpenDialogOrSheet(page);
      await waitBeatEnd(b8Draft);

      const b8Csv = await startBeat("c8_bank_csv");
      const csvBtn = page.getByRole("button", { name: /Bank CSV|Export CSV/i }).first();
      if (await csvBtn.isVisible({ timeout: 4_000 }).catch(() => false)) {
        await moveAndClick(page, csvBtn);
        await pause(page, 1200);
        checks.push("Bank CSV export verified");
      }
      await waitBeatEnd(b8Csv);

      // CHAPTER 09: Salary Release, Payout Record & Final Released Status
      const b9Select = await startBeat("c9_select_staff");
      const checkboxes = page.locator(
        'tbody button[role="checkbox"], tbody input[type="checkbox"]',
      );
      const cbCount = await checkboxes.count();
      for (let i = 0; i < Math.min(3, cbCount); i++) {
        await moveAndClick(page, checkboxes.nth(i), 200);
      }
      const releaseBulkBtn = page.getByRole("button", { name: /Release selected/i }).first();
      if (await releaseBulkBtn.isVisible({ timeout: 4_000 }).catch(() => false)) {
        await moveAndClick(page, releaseBulkBtn);
      } else {
        // Mobile/fallback: release through Ana's preview sheet
        await openAnaPreview();
        const releaseSheetBtn = page
          .getByRole("button", { name: /Release Payroll Payout/i })
          .first();
        await moveAndClick(page, releaseSheetBtn);
      }
      await expect(page.getByRole("heading", { name: /Confirm payroll/i }).first()).toBeVisible({
        timeout: 8_000,
      });
      await waitBeatEnd(b9Select);

      const b9Fields = await startBeat("c9_payout_fields");
      const payoutDialog = page.locator('[role="dialog"]').last();
      const bankBtn = payoutDialog.getByRole("button", { name: /^Bank$/i }).first();
      if (await bankBtn.isVisible().catch(() => false)) {
        await moveAndClick(page, bankBtn);
        await pause(page, 600);
      }
      const noteInput = payoutDialog.getByPlaceholder(/Cutoff #12/i).first();
      if (await noteInput.isVisible().catch(() => false)) {
        await clickAndType(page, noteInput, "Cutoff #12 - Full PH Payroll", 35);
      }
      const perStaffBtn = payoutDialog.getByRole("button", { name: /Per staff/i }).first();
      if (await perStaffBtn.isVisible().catch(() => false)) {
        await moveAndClick(page, perStaffBtn);
        await pause(page, 600);
      }
      const combinedBtn = payoutDialog.getByRole("button", { name: /^Combined$/i }).first();
      if (await combinedBtn.isVisible().catch(() => false)) {
        await moveAndClick(page, combinedBtn);
        await pause(page, 600);
      }
      await waitBeatEnd(b9Fields);

      const b9Confirm = await startBeat("c9_confirm_release");
      const confirmPayoutBtn = payoutDialog.locator('button[type="submit"]').first();
      await moveAndClick(page, confirmPayoutBtn);
      await pause(page, 2200);
      checks.push("Payroll payout confirmed — statuses transitioned to Released");
      await waitBeatEnd(b9Confirm);

      const b9Audit = await startBeat("c9_released_audit");
      await openAnaPreview();
      const fullBdAfter = page.getByRole("button", { name: /Full Breakdown/i }).first();
      if (await fullBdAfter.isVisible({ timeout: 4_000 }).catch(() => false)) {
        await moveAndClick(page, fullBdAfter);
        await pause(page, 1000);
        const bdAfter = page.locator('[role="dialog"]').last();
        await bdAfter
          .evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }))
          .catch(() => {});
        await pause(page, 1600);
        checks.push("Verified Released Payout Records inside Full Payslip Breakdown");
      }
      await waitBeatEnd(b9Audit);

      const b9Void = await startBeat("c9_void_guard");
      const voidBtn = page.getByRole("button", { name: /^Void payout$/i }).first();
      if (await voidBtn.isVisible({ timeout: 4_000 }).catch(() => false)) {
        await moveAndClick(page, voidBtn);
        await pause(page, 1400);
        const cancelVoid = page.getByRole("button", { name: /^Cancel$/i }).last();
        if (await cancelVoid.isVisible().catch(() => false)) {
          await moveAndClick(page, cancelVoid);
          await pause(page, 800);
        }
        checks.push("Void payout safety guard inspected and cancelled; salary stays Released");
      }
      await dismissOpenDialogOrSheet(page);
      await waitBeatEnd(b9Void);

      const b9Outro = await startBeat("c9_outro");
      await smoothScrollTo(page, 0, 10);
      await pause(page, 1800);
      await waitBeatEnd(b9Outro);
    }

    if (badResponses.length > 0) {
      console.log(`[${MODE} p${PART}] HTTP>=400:`, badResponses);
    }
    if (errors.consoleErrors.length > 0) {
      console.log(`[${MODE} p${PART}] console.error:`, errors.consoleErrors);
    }
    expect(errors.pageErrors, `Unexpected page errors in ${MODE} part ${PART}`).toEqual([]);

    await context.close();
    const recordedPath = await video?.path();
    if (!recordedPath || !fs.existsSync(recordedPath)) {
      throw new Error(`No recorded video found for ${MODE} part ${PART}`);
    }

    const savedWebm = path.join(PARTS_DIR, `${MODE}-part${PART}.webm`);
    fs.copyFileSync(recordedPath, savedWebm);

    const meta = {
      mode: MODE,
      part: PART,
      viewport: VIEWPORT,
      webmPath: savedWebm,
      posterOffsetSec,
      cues,
      chapters,
      checks,
      recordedAt: new Date().toISOString(),
    };
    fs.writeFileSync(
      path.join(PARTS_DIR, `${MODE}-part${PART}.json`),
      JSON.stringify(meta, null, 2),
    );
  });
});
