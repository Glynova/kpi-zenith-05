/**
 * Prints self-contained HTML via a hidden sandboxed iframe instead of window.open
 * or document.write, so iframe previews and popup blockers never block printing.
 */
export function printHtmlDocument(html: string): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(false);

  return new Promise((resolve) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      iframe.remove();
    };

    iframe.onload = () => {
      const win = iframe.contentWindow;
      if (!win) {
        cleanup();
        resolve(false);
        return;
      }
      try {
        win.addEventListener("afterprint", cleanup, { once: true });
        win.focus();
        win.print();
        window.setTimeout(cleanup, 60_000);
        resolve(true);
      } catch {
        cleanup();
        resolve(false);
      }
    };

    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  });
}
