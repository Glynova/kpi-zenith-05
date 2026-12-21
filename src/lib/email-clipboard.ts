export type RichEmailCopyResult = "rich" | "plain" | "failed";

/**
 * Copies a styled HTML email layout together with a plain-text fallback to the clipboard.
 * When pasted into Gmail or other rich email editors (Ctrl+V / Cmd+V), the full visual
 * layout (tables, borders, typography, colors) is preserved.
 */
export async function copyRichEmailToClipboard(
  html: string,
  plainText: string,
): Promise<RichEmailCopyResult> {
  if (typeof navigator === "undefined" || !navigator.clipboard) {
    return "failed";
  }

  // Prefer writing both text/html and text/plain so rich editors preserve the layout.
  if (
    typeof ClipboardItem !== "undefined" &&
    typeof navigator.clipboard.write === "function" &&
    html.trim().length > 0
  ) {
    try {
      const item = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([plainText], { type: "text/plain" }),
      });
      await navigator.clipboard.write([item]);
      return "rich";
    } catch {
      // Fall through to plain-text copy if rich ClipboardItem is blocked/unsupported.
    }
  }

  if (typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(plainText);
      return "plain";
    } catch {
      return "failed";
    }
  }

  return "failed";
}

/**
 * Determines whether a compose dialog should automatically copy its formatted HTML
 * layout when opened. Guards against duplicate copies across re-renders.
 */
export function shouldAutoCopyHtmlOnOpen(params: {
  open: boolean;
  hasHtml: boolean;
  autoCopyOnOpen: boolean;
  alreadyCopied: boolean;
}): boolean {
  return params.open && params.hasHtml && params.autoCopyOnOpen && !params.alreadyCopied;
}
