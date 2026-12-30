export const DEFAULT_GMAIL_WEB_BODY_LIMIT = 1800;
export const DEFAULT_GMAIL_WEB_TRUNCATION_NOTE = "... (Draft truncated for browser link)";

export type GmailWebComposeOptions = {
  to?: string;
  subject?: string;
  body?: string;
  cc?: string;
  bcc?: string;
  maxBodyLength?: number;
  truncationNote?: string;
};

/**
 * Builds an official Gmail web compose URL that opens a full-screen draft
 * in the user's already-signed-in browser Gmail tab without requiring OAuth.
 */
export function buildGmailWebComposeUrl(options: GmailWebComposeOptions): string {
  const params = new URLSearchParams({
    view: "cm",
    fs: "1",
  });

  if (options.to?.trim()) params.set("to", options.to.trim());
  if (options.subject?.trim()) params.set("su", options.subject.trim());
  if (options.cc?.trim()) params.set("cc", options.cc.trim());
  if (options.bcc?.trim()) params.set("bcc", options.bcc.trim());

  if (options.body) {
    const maxBodyLength =
      typeof options.maxBodyLength === "number" && options.maxBodyLength > 0
        ? options.maxBodyLength
        : DEFAULT_GMAIL_WEB_BODY_LIMIT;
    const truncationNote = options.truncationNote ?? DEFAULT_GMAIL_WEB_TRUNCATION_NOTE;
    const safeBody =
      options.body.length > maxBodyLength
        ? `${options.body.slice(0, maxBodyLength).trimEnd()}\n\n${truncationNote}`
        : options.body;
    params.set("body", safeBody);
  }

  return `https://mail.google.com/mail/?${params.toString()}`;
}
