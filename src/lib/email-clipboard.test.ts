import { afterEach, describe, expect, it, vi } from "vitest";

import { copyRichEmailToClipboard, shouldAutoCopyHtmlOnOpen } from "./email-clipboard";

const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const originalClipboardItem = globalThis.ClipboardItem;

function stubNavigatorClipboard(clipboard: Record<string, unknown> | undefined) {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { clipboard },
  });
}

afterEach(() => {
  if (originalClipboardDescriptor) {
    Object.defineProperty(globalThis, "navigator", originalClipboardDescriptor);
  }
  if (originalClipboardItem !== undefined) {
    globalThis.ClipboardItem = originalClipboardItem;
  } else {
    delete (globalThis as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
  }
  vi.restoreAllMocks();
});

describe("copyRichEmailToClipboard", () => {
  it("writes both text/html and text/plain via ClipboardItem when supported", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    const capturedItems: Record<string, Blob>[] = [];

    globalThis.ClipboardItem = class MockClipboardItem {
      constructor(items: Record<string, Blob>) {
        capturedItems.push(items);
      }
    } as unknown as typeof ClipboardItem;

    stubNavigatorClipboard({ write, writeText });

    const result = await copyRichEmailToClipboard("<h1>Payslip</h1>", "Payslip");
    expect(result).toBe("rich");
    expect(write).toHaveBeenCalledTimes(1);
    expect(writeText).not.toHaveBeenCalled();
    expect(capturedItems[0]["text/html"]?.type).toBe("text/html");
    expect(capturedItems[0]["text/plain"]?.type).toBe("text/plain");
  });

  it("falls back to plain text when rich ClipboardItem write fails", async () => {
    const write = vi.fn().mockRejectedValue(new Error("blocked"));
    const writeText = vi.fn().mockResolvedValue(undefined);

    globalThis.ClipboardItem = class MockClipboardItem {
      constructor(_items: Record<string, Blob>) {}
    } as unknown as typeof ClipboardItem;

    stubNavigatorClipboard({ write, writeText });

    const result = await copyRichEmailToClipboard("<h1>Payslip</h1>", "Payslip plain");
    expect(result).toBe("plain");
    expect(writeText).toHaveBeenCalledWith("Payslip plain");
  });

  it("returns failed when clipboard API is unavailable or rejects", async () => {
    stubNavigatorClipboard(undefined);
    expect(await copyRichEmailToClipboard("<p>Hi</p>", "Hi")).toBe("failed");

    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    stubNavigatorClipboard({ writeText });
    expect(await copyRichEmailToClipboard("<p>Hi</p>", "Hi")).toBe("failed");
  });
});

describe("shouldAutoCopyHtmlOnOpen", () => {
  it("returns true only when open, html exists, autoCopyOnOpen is enabled, and not yet copied", () => {
    expect(
      shouldAutoCopyHtmlOnOpen({
        open: true,
        hasHtml: true,
        autoCopyOnOpen: true,
        alreadyCopied: false,
      }),
    ).toBe(true);

    expect(
      shouldAutoCopyHtmlOnOpen({
        open: true,
        hasHtml: true,
        autoCopyOnOpen: false,
        alreadyCopied: false,
      }),
    ).toBe(false);

    expect(
      shouldAutoCopyHtmlOnOpen({
        open: true,
        hasHtml: true,
        autoCopyOnOpen: true,
        alreadyCopied: true,
      }),
    ).toBe(false);

    expect(
      shouldAutoCopyHtmlOnOpen({
        open: false,
        hasHtml: true,
        autoCopyOnOpen: true,
        alreadyCopied: false,
      }),
    ).toBe(false);

    expect(
      shouldAutoCopyHtmlOnOpen({
        open: true,
        hasHtml: false,
        autoCopyOnOpen: true,
        alreadyCopied: false,
      }),
    ).toBe(false);
  });
});
