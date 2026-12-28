import { execFileSync } from "node:child_process";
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
  seedDemoWorkspace,
  smoothScrollTo,
  waitForAppIdle,
} from "./demo-helpers";

const PUBLIC_VIDEO_DIR = path.resolve("public/demo-videos");
const WEBM_OUTPUT_PATH = path.join(PUBLIC_VIDEO_DIR, "staff-timeclock-payslips-demo.webm");
const MP4_OUTPUT_PATH = path.join(PUBLIC_VIDEO_DIR, "staff-timeclock-payslips-demo.mp4");
const AUDIT_DIR = path.resolve("test-results/staff-payroll-audit");

test.describe("Staff, Time Clock & Employee Payslips Demo", () => {
  test("records clean raw desktop demo walkthrough (1280x720)", async ({ browser }) => {
    fs.mkdirSync(PUBLIC_VIDEO_DIR, { recursive: true });
    fs.mkdirSync(AUDIT_DIR, { recursive: true });

    const rawVideoDir = path.resolve("/tmp/pw-staff-payroll-demo");
    fs.rmSync(rawVideoDir, { recursive: true, force: true });
    fs.mkdirSync(rawVideoDir, { recursive: true });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      colorScheme: "light",
      deviceScaleFactor: 1,
      serviceWorkers: "block",
      recordVideo: {
        dir: rawVideoDir,
        size: { width: 1280, height: 720 },
      },
    });
    await enableLocalPreviewMode(context);

    const page = await context.newPage();
    const errors = installPageErrorTracker(page);
    const badResponses: string[] = [];
    page.on("response", (r) => {
      if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`);
    });
    const video = page.video();

    // Seed workspace before starting on /employees so the video opens straight on Staff.
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForAppIdle(page);
    await seedDemoWorkspace(page);
    await pause(page, 250);

    // ------------------------------------------------------------------
    // 1. STAFF FEATURES (/employees)
    // ------------------------------------------------------------------
    await test.step("Staff directory, add staff & ID badge preview", async () => {
      await navigateInApp(page, "/employees");
      await waitForAppIdle(page);
      await clearDemoOverlays(page);

      await expect(page.getByRole("heading", { name: /^Staff$/i })).toBeVisible();
      await expect(page.getByText(DEMO_STAFF_PINS.ana.name)).toBeVisible();
      await expect(page.getByText(DEMO_STAFF_PINS.ben.name)).toBeVisible();
      await expect(page.getByText(DEMO_STAFF_PINS.clara.name)).toBeVisible();
      await pause(page, 1800);

      // Open Add staff modal and add a realistic new employee
      await page
        .getByRole("button", { name: /^Add staff$/i })
        .first()
        .click();
      await expect(page.getByRole("heading", { name: /^Add staff$/i })).toBeVisible();
      await pause(page, 600);

      await page.getByPlaceholder("Full name").fill("Marco Villanueva");
      await page.getByPlaceholder("EMP-0001", { exact: true }).fill("EMP-0004");
      await page.getByPlaceholder("Mobile number").fill("+63 917 554 2219");
      await page.getByPlaceholder("0", { exact: true }).first().fill("700");
      await page.getByPlaceholder("name@company.com").fill("marco@roastery.ph");
      await page.getByPlaceholder("4 to 6 digit passcode").fill("4826");
      await pause(page, 1400);

      await page.getByRole("button", { name: /Save staff member/i }).click();
      await expect(page.getByRole("button", { name: /Marco Villanueva/i }).first()).toBeVisible({
        timeout: 10_000,
      });
      await pause(page, 1500);

      // Open Ana Cruz to showcase profile edit, barcode ID badge & statutory preview
      await page.getByText(DEMO_STAFF_PINS.ana.name).first().click();
      await expect(page.getByPlaceholder("Full name")).toHaveValue(DEMO_STAFF_PINS.ana.name);
      await pause(page, 1600);

      // Smooth scroll inside modal if scrollable to show badge / PIN section
      const dialog = page.locator('[role="dialog"]').first();
      if ((await dialog.count()) > 0) {
        await dialog
          .evaluate((el) => {
            el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
          })
          .catch(() => {});
        await pause(page, 1200);
        await page.keyboard.press("Escape");
      } else {
        const closeBtn = page.getByRole("button", { name: /^Close$/i }).first();
        if (await closeBtn.isVisible().catch(() => false)) {
          await closeBtn.click();
        } else {
          await page.keyboard.press("Escape");
        }
      }
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      await pause(page, 700);
      await page.screenshot({ path: path.join(AUDIT_DIR, "desktop-employees.png") });
    });

    // ------------------------------------------------------------------
    // 2. TIME CLOCK (/time-clock)
    // ------------------------------------------------------------------
    await test.step("Time Clock filters, Employee ID punch-in & undo", async () => {
      await navigateInApp(page, "/time-clock");
      await waitForAppIdle(page);
      await clearDemoOverlays(page);

      const idInput = page.getByPlaceholder(/EMP-0001/i);
      await expect(idInput).toBeVisible();
      await pause(page, 1500);

      // Filter tabs: On shift -> Off today -> All
      const onShiftBtn = page.getByRole("button", { name: /^On shift/i }).first();
      const offTodayBtn = page.getByRole("button", { name: /^Off today/i }).first();
      const allBtn = page.getByRole("button", { name: /^All/i }).first();

      if (await onShiftBtn.isVisible().catch(() => false)) {
        await onShiftBtn.click();
        await pause(page, 900);
      }
      if (await offTodayBtn.isVisible().catch(() => false)) {
        await offTodayBtn.click();
        await pause(page, 900);
      }
      if (await allBtn.isVisible().catch(() => false)) {
        await allBtn.click();
        await pause(page, 800);
      }

      // Clock in Ana Cruz via Employee ID
      await idInput.click();
      await idInput.fill(DEMO_STAFF_PINS.ana.code);
      await pause(page, 700);
      await idInput.press("Enter");
      await pause(page, 1800);

      // Confirm scan banner & Undo action appear
      const undoBtn = page.getByRole("button", { name: /^Undo$/i }).first();
      await expect(undoBtn).toBeVisible({ timeout: 10_000 });
      await page.screenshot({ path: path.join(AUDIT_DIR, "desktop-time-clock.png") });

      // Demonstrate Undo cleanly, then punch Ana back in so live roster shows her on shift
      await undoBtn.click();
      await pause(page, 1200);

      await idInput.click();
      await idInput.fill(DEMO_STAFF_PINS.ana.code);
      await pause(page, 500);
      await idInput.press("Enter");
      await pause(page, 1500);

      await smoothScrollTo(page, 420, 10);
      await pause(page, 1000);
      await smoothScrollTo(page, 0, 8);
      await pause(page, 600);
    });

    // ------------------------------------------------------------------
    // 3. EMPLOYEE PAYSLIPS (/attendance)
    // ------------------------------------------------------------------
    await test.step("Employee Payslips KPIs, drawer, breakdown & Generate modal", async () => {
      await navigateInApp(page, "/attendance");
      await waitForAppIdle(page);
      await clearDemoOverlays(page);

      await expect(
        page.getByRole("heading", { name: /Employee Payslip Management/i }),
      ).toBeVisible();
      await pause(page, 1800);

      // Search filter check
      const searchInput = page.getByPlaceholder(/Search employee name or ID/i);
      await expect(searchInput).toBeVisible();
      await searchInput.fill("Ana");
      await pause(page, 900);
      await expect(page.getByText(DEMO_STAFF_PINS.ana.name).first()).toBeVisible();
      await searchInput.fill("");
      await pause(page, 700);

      // Open Ana Cruz Payslip Preview drawer
      const anaRow = page.locator("tbody tr", { hasText: DEMO_STAFF_PINS.ana.name }).first();
      await expect(anaRow).toBeVisible();
      await anaRow.click();
      await expect(page.getByText(/Payslip Preview/i).first()).toBeVisible({ timeout: 10_000 });
      await pause(page, 1800);

      await page.screenshot({ path: path.join(AUDIT_DIR, "desktop-attendance-drawer.png") });

      // Close drawer cleanly
      await page.keyboard.press("Escape");
      await pause(page, 700);

      // Open Full breakdown dialog from row button or menu
      const fullBreakdownBtn = page.getByRole("button", { name: /Full breakdown/i }).first();
      if (await fullBreakdownBtn.isVisible().catch(() => false)) {
        await fullBreakdownBtn.click();
        await pause(page, 1800);
        await page.keyboard.press("Escape");
        await pause(page, 600);
      }

      // Open Generate & Send modal (preview only — do NOT send real emails)
      const generateBtn = page.getByRole("button", { name: /Generate & Send/i }).first();
      await expect(generateBtn).toBeVisible();
      await generateBtn.click();
      await pause(page, 1800);
      await page.keyboard.press("Escape");
      await pause(page, 900);

      await page.screenshot({ path: path.join(AUDIT_DIR, "desktop-attendance.png") });
    });

    await context.close();

    if (video) {
      await video.saveAs(WEBM_OUTPUT_PATH);
      fs.rmSync(rawVideoDir, { recursive: true, force: true });
    }

    // Export H.264 MP4 (yuv420p + faststart)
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

    expect(fs.existsSync(WEBM_OUTPUT_PATH)).toBe(true);
    expect(fs.existsSync(MP4_OUTPUT_PATH)).toBe(true);

    if (badResponses.length > 0) {
      console.warn("HTTP_ERRORS_DESKTOP:", JSON.stringify(badResponses, null, 2));
    }
    if (errors.consoleErrors.length > 0) {
      console.warn("CONSOLE_ERRORS_DESKTOP:", JSON.stringify(errors.consoleErrors, null, 2));
    }
    expect(
      errors.pageErrors,
      `Uncaught page errors during desktop demo:\n${errors.pageErrors.join("\n")}`,
    ).toEqual([]);
  });

  test("audits Staff, Time Clock & Employee Payslips on mobile (390x844)", async ({ browser }) => {
    fs.mkdirSync(AUDIT_DIR, { recursive: true });

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      colorScheme: "light",
      deviceScaleFactor: 2,
      serviceWorkers: "block",
      recordVideo: undefined,
    });
    await enableLocalPreviewMode(context);

    const page = await context.newPage();
    const errors = installPageErrorTracker(page);
    const mobileBadResponses: string[] = [];
    page.on("response", (r) => {
      if (r.status() >= 400) mobileBadResponses.push(`${r.status()} ${r.url()}`);
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForAppIdle(page);
    await seedDemoWorkspace(page);

    const routesToAudit = [
      { path: "/employees", name: "mobile-employees.png" },
      { path: "/time-clock", name: "mobile-time-clock.png" },
      { path: "/attendance", name: "mobile-attendance.png" },
    ];

    const overflowIssues: string[] = [];

    for (const r of routesToAudit) {
      await navigateInApp(page, r.path);
      await waitForAppIdle(page);
      await clearDemoOverlays(page);
      await pause(page, 600);

      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        bodyScrollWidth: document.body.scrollWidth,
      }));
      if (metrics.scrollWidth > metrics.innerWidth + 1) {
        overflowIssues.push(
          `${r.path}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
        );
      }

      await page.screenshot({ path: path.join(AUDIT_DIR, r.name), fullPage: true });
    }

    // Verify mobile /attendance header buttons sit side-by-side at equal width & height
    const attendanceMetrics = await page.evaluate(() => {
      const buttons = Array.from(
        document.querySelectorAll("main > div > header > div:first-child button"),
      ).map((btn) => {
        const rect = btn.getBoundingClientRect();
        return {
          text: (btn.textContent || "").trim(),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          top: Math.round(rect.top),
          right: Math.round(rect.right),
        };
      });
      const kpiCards = Array.from(
        document.querySelectorAll("main > div > section:first-of-type > div"),
      ).map((card) => {
        const rect = card.getBoundingClientRect();
        return {
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          top: Math.round(rect.top),
          right: Math.round(rect.right),
        };
      });
      return { buttons, kpiCards };
    });
    console.log("MOBILE_ATTENDANCE_METRICS:", JSON.stringify(attendanceMetrics));

    await context.close();

    if (mobileBadResponses.length > 0) {
      console.warn("HTTP_ERRORS_MOBILE:", JSON.stringify(mobileBadResponses, null, 2));
    }
    if (errors.consoleErrors.length > 0) {
      console.warn("CONSOLE_ERRORS_MOBILE:", JSON.stringify(errors.consoleErrors, null, 2));
    }
    expect(
      overflowIssues,
      `Mobile horizontal overflow detected:\n${overflowIssues.join("\n")}`,
    ).toEqual([]);
    expect(
      errors.pageErrors,
      `Uncaught page errors during mobile audit:\n${errors.pageErrors.join("\n")}`,
    ).toEqual([]);
  });

  test("records clean raw mobile demo walkthrough (390x844)", async ({ browser }) => {
    const mobileWebmPath = path.join(PUBLIC_VIDEO_DIR, "staff-timeclock-payslips-mobile-demo.webm");
    const mobileMp4Path = path.join(PUBLIC_VIDEO_DIR, "staff-timeclock-payslips-mobile-demo.mp4");
    const rawMobileVideoDir = path.resolve("/tmp/pw-staff-payroll-mobile-demo");
    fs.mkdirSync(PUBLIC_VIDEO_DIR, { recursive: true });
    fs.rmSync(rawMobileVideoDir, { recursive: true, force: true });
    fs.mkdirSync(rawMobileVideoDir, { recursive: true });

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      colorScheme: "light",
      deviceScaleFactor: 1,
      serviceWorkers: "block",
      recordVideo: {
        dir: rawMobileVideoDir,
        size: { width: 390, height: 844 },
      },
    });
    await enableLocalPreviewMode(context);

    const page = await context.newPage();
    const errors = installPageErrorTracker(page);
    const video = page.video();

    // Seed workspace before starting the walkthrough on /employees
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await waitForAppIdle(page);
    await seedDemoWorkspace(page);
    await pause(page, 250);

    // 1. STAFF FEATURES (/employees)
    await test.step("Mobile Staff directory, add staff & ID badge modal", async () => {
      await navigateInApp(page, "/employees");
      await waitForAppIdle(page);
      await clearDemoOverlays(page);

      await expect(page.getByRole("heading", { name: /^Staff$/i })).toBeVisible();
      await pause(page, 1800);

      // Open Add staff sheet and create Marco Villanueva
      await page
        .getByRole("button", { name: /^Add staff$/i })
        .first()
        .click();
      await expect(page.getByRole("heading", { name: /^Add staff$/i })).toBeVisible();
      await pause(page, 700);

      await page.getByPlaceholder("Full name").fill("Marco Villanueva");
      await page.getByPlaceholder("EMP-0001", { exact: true }).fill("EMP-0004");
      await page.getByPlaceholder("Mobile number").fill("+63 917 554 2219");
      await page.getByPlaceholder("0", { exact: true }).first().fill("700");
      await page.getByPlaceholder("name@company.com").fill("marco@roastery.ph");
      await page.getByPlaceholder("4 to 6 digit passcode").fill("4826");
      await pause(page, 1100);

      await page.getByRole("button", { name: /Save staff member/i }).click();
      await expect(page.getByRole("button", { name: /Marco Villanueva/i }).first()).toBeVisible({
        timeout: 10_000,
      });
      await pause(page, 1500);

      // Scroll slightly to show the newly added staff member, then open Ana Cruz badge modal
      await smoothScrollTo(page, 240, 8);
      await pause(page, 1000);
      await smoothScrollTo(page, 0, 8);
      await pause(page, 400);

      await page.getByText(DEMO_STAFF_PINS.ana.name).first().click();
      await expect(page.getByPlaceholder("Full name")).toHaveValue(DEMO_STAFF_PINS.ana.name);
      await pause(page, 1500);

      await page.keyboard.press("Escape");
      await page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });
      await pause(page, 700);
    });

    // 2. TIME CLOCK (/time-clock)
    await test.step("Mobile Time Clock filters, ID punch-in & undo", async () => {
      await navigateInApp(page, "/time-clock");
      await waitForAppIdle(page);
      await clearDemoOverlays(page);

      const idInput = page.getByPlaceholder(/EMP-0001/i);
      await expect(idInput).toBeVisible();
      await pause(page, 1500);

      // Punch in Ana Cruz by Employee ID
      await idInput.click();
      await idInput.fill(DEMO_STAFF_PINS.ana.code);
      await pause(page, 600);
      await idInput.press("Enter");
      await pause(page, 1500);

      const undoBtn = page.getByRole("button", { name: /^Undo$/i }).first();
      await expect(undoBtn).toBeVisible({ timeout: 10_000 });
      await pause(page, 900);

      // Scroll down to showcase live mobile shift cards
      await smoothScrollTo(page, 520, 10);
      await pause(page, 1400);

      const onShiftBtn = page.getByRole("button", { name: /^On shift/i }).first();
      if (await onShiftBtn.isVisible().catch(() => false)) {
        await onShiftBtn.click();
        await pause(page, 900);
      }
      const allBtn = page.getByRole("button", { name: /^All/i }).first();
      if (await allBtn.isVisible().catch(() => false)) {
        await allBtn.click();
        await pause(page, 700);
      }

      await smoothScrollTo(page, 0, 8);
      await pause(page, 500);
    });

    // 3. EMPLOYEE PAYSLIPS (/attendance)
    await test.step("Mobile Employee Payslips KPIs, drawer & Generate modal", async () => {
      await navigateInApp(page, "/attendance");
      await waitForAppIdle(page);
      await clearDemoOverlays(page);

      await expect(
        page.getByRole("heading", { name: /Employee Payslip Management/i }),
      ).toBeVisible();
      await pause(page, 1800);

      // Scroll gently to show the 2x2 KPI cards and employee table
      await smoothScrollTo(page, 260, 8);
      await pause(page, 1200);

      // Open Ana Cruz Payslip Preview drawer
      const anaRow = page.locator("tbody tr", { hasText: DEMO_STAFF_PINS.ana.name }).first();
      await expect(anaRow).toBeVisible();
      await anaRow.click();
      await expect(page.getByText(/Payslip Preview/i).first()).toBeVisible({ timeout: 10_000 });
      await pause(page, 2000);

      await page.keyboard.press("Escape");
      await pause(page, 700);

      await smoothScrollTo(page, 0, 8);
      await pause(page, 500);

      // Open Generate & Send modal (preview only)
      const generateBtn = page.getByRole("button", { name: /Generate/i }).first();
      if (await generateBtn.isVisible().catch(() => false)) {
        await generateBtn.click();
        await pause(page, 1600);
        await page.keyboard.press("Escape");
        await pause(page, 700);
      }
    });

    await context.close();

    if (video) {
      await video.saveAs(mobileWebmPath);
      fs.rmSync(rawMobileVideoDir, { recursive: true, force: true });
    }

    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-i",
        mobileWebmPath,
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
        mobileMp4Path,
      ],
      { stdio: "inherit" },
    );

    expect(fs.existsSync(mobileWebmPath)).toBe(true);
    expect(fs.existsSync(mobileMp4Path)).toBe(true);
    expect(
      errors.pageErrors,
      `Uncaught page errors during mobile demo:\n${errors.pageErrors.join("\n")}`,
    ).toEqual([]);
  });
});
