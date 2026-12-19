import type { BrowserContext, Locator, Page } from "@playwright/test";

export type OverlayPlacement = "bottom" | "high";

export type TutorialBeatState = {
  chapterNumber: string;
  chapterTitle: string;
  caption: string;
  placement?: OverlayPlacement;
};

/**
 * Installs a persistent, non-intrusive tutorial overlay (chapter badge, frosted
 * bottom caption bar, animated cursor & click ripple) strictly inside the
 * Playwright browser context so application source files stay untouched.
 */
export async function installTutorialOverlay(
  context: BrowserContext,
  options: { isMobile: boolean },
): Promise<void> {
  const isMobile = options.isMobile;

  await context.addInitScript((mobileFlag: boolean) => {
    const STYLE_ID = "__daraven-tutorial-style";
    const ROOT_ID = "__daraven-tutorial-root";
    const STATE_KEY = "__daravenTutorialState";

    function ensureOverlay() {
      if (!document.head || !document.body) return null;

      if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = `
          #${ROOT_ID} {
            position: fixed;
            inset: 0;
            pointer-events: none;
            z-index: 2147483600;
            font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          }
          #${ROOT_ID} .dt-chapter {
            position: fixed;
            top: ${mobileFlag ? "8px" : "14px"};
            left: ${mobileFlag ? "auto" : "14px"};
            right: ${mobileFlag ? "10px" : "auto"};
            display: inline-flex;
            align-items: center;
            gap: ${mobileFlag ? "6px" : "8px"};
            padding: ${mobileFlag ? "5px 10px" : "6px 13px"};
            border-radius: 999px;
            background: rgba(12, 20, 38, 0.90);
            border: 1px solid rgba(255, 255, 255, 0.16);
            box-shadow: 0 8px 24px -10px rgba(2, 6, 23, 0.55);
            backdrop-filter: blur(10px);
            -webkit-backdrop-filter: blur(10px);
            color: #f8fafc;
            font-size: ${mobileFlag ? "11px" : "12.5px"};
            font-weight: 700;
            letter-spacing: -0.01em;
            line-height: 1.2;
            transition: opacity 220ms ease, transform 220ms ease;
          }
          #${ROOT_ID} .dt-chapter-num {
            display: inline-grid;
            place-items: center;
            min-width: ${mobileFlag ? "20px" : "22px"};
            height: ${mobileFlag ? "18px" : "20px"};
            padding: 0 5px;
            border-radius: 999px;
            background: #2563eb;
            color: #ffffff;
            font-size: ${mobileFlag ? "10px" : "11px"};
            font-weight: 800;
            font-variant-numeric: tabular-nums;
          }
          #${ROOT_ID} .dt-caption-wrap {
            position: fixed;
            left: 50%;
            bottom: ${mobileFlag ? "14px" : "18px"};
            transform: translateX(-50%);
            width: ${mobileFlag ? "calc(100% - 20px)" : "min(860px, calc(100% - 48px))"};
            display: flex;
            justify-content: center;
            transition: bottom 220ms ease, opacity 220ms ease;
          }
          #${ROOT_ID} .dt-caption-wrap[data-placement="high"] {
            bottom: ${mobileFlag ? "144px" : "86px"};
          }
          #${ROOT_ID} .dt-caption {
            background: rgba(12, 20, 38, 0.92);
            border: 1px solid rgba(255, 255, 255, 0.16);
            box-shadow: 0 14px 36px -12px rgba(2, 6, 23, 0.65);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            color: #f8fafc;
            border-radius: ${mobileFlag ? "12px" : "14px"};
            padding: ${mobileFlag ? "8px 12px" : "10px 18px"};
            font-size: ${mobileFlag ? "12px" : "15px"};
            font-weight: 600;
            line-height: 1.38;
            text-align: center;
            letter-spacing: -0.01em;
            max-width: 100%;
          }
          #${ROOT_ID} .dt-cursor {
            position: fixed;
            top: 0;
            left: 0;
            width: ${mobileFlag ? "22px" : "20px"};
            height: ${mobileFlag ? "22px" : "20px"};
            margin-left: ${mobileFlag ? "-11px" : "-10px"};
            margin-top: ${mobileFlag ? "-11px" : "-10px"};
            border-radius: 999px;
            background: rgba(37, 99, 235, 0.28);
            border: 2.5px solid #2563eb;
            box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.92), 0 6px 18px rgba(37, 99, 235, 0.45);
            transform: translate3d(-100px, -100px, 0);
            transition: transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease;
            opacity: 0;
          }
          #${ROOT_ID} .dt-ripple {
            position: fixed;
            width: 16px;
            height: 16px;
            margin-left: -8px;
            margin-top: -8px;
            border-radius: 999px;
            border: 3px solid #2563eb;
            background: rgba(37, 99, 235, 0.18);
            animation: dtRippleAnim 620ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
          }
          @keyframes dtRippleAnim {
            0% {
              transform: scale(0.8);
              opacity: 0.95;
            }
            100% {
              transform: scale(3.4);
              opacity: 0;
            }
          }
          #${ROOT_ID} .dt-highlight-box {
            position: fixed;
            border-radius: 12px;
            border: 2.5px solid #2563eb;
            box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.18);
            transition: opacity 220ms ease;
          }
        `;
        document.head.appendChild(style);
      }

      let root = document.getElementById(ROOT_ID);
      if (!root) {
        root = document.createElement("div");
        root.id = ROOT_ID;

        const chapter = document.createElement("div");
        chapter.className = "dt-chapter";
        chapter.style.opacity = "0";
        const num = document.createElement("span");
        num.className = "dt-chapter-num";
        const title = document.createElement("span");
        title.className = "dt-chapter-title";
        chapter.append(num, title);

        const capWrap = document.createElement("div");
        capWrap.className = "dt-caption-wrap";
        capWrap.style.opacity = "0";
        const cap = document.createElement("div");
        cap.className = "dt-caption";
        capWrap.appendChild(cap);

        const cursor = document.createElement("div");
        cursor.className = "dt-cursor";

        root.append(chapter, capWrap, cursor);
        document.body.appendChild(root);
      }

      return root;
    }

    function applyState() {
      const state = (window as unknown as Record<string, TutorialBeatState | undefined>)[STATE_KEY];
      const root = ensureOverlay();
      if (!root || !state) return;

      const chapter = root.querySelector(".dt-chapter") as HTMLElement | null;
      const num = root.querySelector(".dt-chapter-num") as HTMLElement | null;
      const title = root.querySelector(".dt-chapter-title") as HTMLElement | null;
      const capWrap = root.querySelector(".dt-caption-wrap") as HTMLElement | null;
      const cap = root.querySelector(".dt-caption") as HTMLElement | null;

      if (chapter && num && title) {
        num.textContent = state.chapterNumber || "";
        title.textContent = state.chapterTitle || "";
        chapter.style.opacity = state.chapterTitle ? "1" : "0";
      }
      if (capWrap && cap) {
        cap.textContent = state.caption || "";
        capWrap.setAttribute("data-placement", state.placement || "bottom");
        capWrap.style.opacity = state.caption ? "1" : "0";
      }
    }

    (window as unknown as Record<string, unknown>).__daravenTutorialSetBeat = (
      state: TutorialBeatState,
    ) => {
      (window as unknown as Record<string, unknown>)[STATE_KEY] = state;
      applyState();
    };

    (window as unknown as Record<string, unknown>).__daravenTutorialCue = (
      x: number,
      y: number,
      clickRipple: boolean,
      rect?: { left: number; top: number; width: number; height: number },
    ) => {
      const root = ensureOverlay();
      if (!root) return;

      const cursor = root.querySelector(".dt-cursor") as HTMLElement | null;
      if (cursor) {
        cursor.style.opacity = "1";
        cursor.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      }

      if (rect && rect.width > 0 && rect.height > 0) {
        const box = document.createElement("div");
        box.className = "dt-highlight-box";
        box.style.left = `${Math.max(0, rect.left - 3)}px`;
        box.style.top = `${Math.max(0, rect.top - 3)}px`;
        box.style.width = `${rect.width + 6}px`;
        box.style.height = `${rect.height + 6}px`;
        root.appendChild(box);
        setTimeout(() => {
          box.style.opacity = "0";
          setTimeout(() => box.remove(), 240);
        }, 720);
      }

      if (clickRipple) {
        const ripple = document.createElement("div");
        ripple.className = "dt-ripple";
        ripple.style.left = `${Math.round(x)}px`;
        ripple.style.top = `${Math.round(y)}px`;
        root.appendChild(ripple);
        setTimeout(() => ripple.remove(), 660);
      }
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => {
        ensureOverlay();
        applyState();
      });
    } else {
      ensureOverlay();
      applyState();
    }

    // Re-attach cleanly if React hydration replaces body children.
    const observer = new MutationObserver(() => {
      if (!document.getElementById(ROOT_ID) && document.body) {
        applyState();
      }
    });
    const startObserve = () => {
      if (document.documentElement) {
        observer.observe(document.documentElement, { childList: true, subtree: true });
      }
    };
    startObserve();
  }, isMobile);
}

export async function setOverlayBeat(page: Page, state: TutorialBeatState): Promise<void> {
  const apply = async () => {
    await page.evaluate((s) => {
      const fn = (window as unknown as Record<string, ((v: TutorialBeatState) => void) | undefined>)
        .__daravenTutorialSetBeat;
      if (typeof fn === "function") fn(s);
    }, state);
  };
  try {
    await apply();
  } catch {
    await page.waitForLoadState("domcontentloaded").catch(() => {});
    await page.waitForTimeout(300);
    await apply().catch(() => {});
  }
}

export async function cueClick(
  page: Page,
  locator: Locator,
  pauseBeforeMs = 450,
  pauseAfterMs = 280,
): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.evaluate(
      ({ x, y, r }) => {
        const fn = (
          window as unknown as Record<
            string,
            | ((
                x: number,
                y: number,
                ripple: boolean,
                rect?: { left: number; top: number; width: number; height: number },
              ) => void)
            | undefined
          >
        ).__daravenTutorialCue;
        if (typeof fn === "function") fn(x, y, true, r);
      },
      { x: cx, y: cy, r: { left: box.x, top: box.y, width: box.width, height: box.height } },
    );
  }
  await page.waitForTimeout(pauseBeforeMs);
  await locator.click();
  if (pauseAfterMs > 0) await page.waitForTimeout(pauseAfterMs);
}

export async function cueFill(
  page: Page,
  locator: Locator,
  value: string,
  opts?: { pauseBeforeMs?: number; delayMs?: number },
): Promise<void> {
  const pauseBeforeMs = opts?.pauseBeforeMs ?? 380;
  const delayMs = opts?.delayMs ?? 32;
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (box) {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.evaluate(
      ({ x, y, r }) => {
        const fn = (
          window as unknown as Record<
            string,
            | ((
                x: number,
                y: number,
                ripple: boolean,
                rect?: { left: number; top: number; width: number; height: number },
              ) => void)
            | undefined
          >
        ).__daravenTutorialCue;
        if (typeof fn === "function") fn(x, y, true, r);
      },
      { x: cx, y: cy, r: { left: box.x, top: box.y, width: box.width, height: box.height } },
    );
  }
  await page.waitForTimeout(pauseBeforeMs);
  await locator.click();
  await locator.fill("");
  await locator.pressSequentially(value, { delay: delayMs });
  await page.waitForTimeout(250);
}
