import {
  encodeBase64UrlUtf8,
  isValidSupplierEmail,
  sanitizeEmailHeaderValue,
} from "@/lib/po-workflow";

export const GMAIL_API_V1_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

export type GmailApiErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "invalid_input"
  | "network"
  | "api_error";

export class GmailApiError extends Error {
  code: GmailApiErrorCode;
  status: number;
  needsReconnect: boolean;

  constructor(message: string, code: GmailApiErrorCode, status = 0) {
    super(message);
    this.name = "GmailApiError";
    this.code = code;
    this.status = status;
    this.needsReconnect = code === "unauthorized" || code === "forbidden";
  }
}

export function isGmailReconnectError(err: unknown): boolean {
  return err instanceof GmailApiError && err.needsReconnect;
}

export type GmailProfile = {
  emailAddress: string;
  messagesTotal?: number;
  threadsTotal?: number;
  historyId?: string;
};

export type GmailMessageInput = {
  from?: string | null;
  to: string;
  cc?: string | null;
  bcc?: string | null;
  subject: string;
  bodyText: string;
  bodyHtml?: string | null;
};

export type GmailMessageHeader = {
  name?: string;
  value?: string;
};

export type GmailMessagePart = {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailMessageHeader[];
  body?: { size?: number; data?: string };
  parts?: GmailMessagePart[];
};

export type GmailMessageResource = {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailMessagePart;
};

export type GmailParsedMessage = {
  id: string;
  threadId: string;
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  date: string;
  snippet: string;
  bodyText: string;
  bodyHtml: string | null;
  internalDateMs: number;
};

export type GmailDraftSummary = {
  draftId: string;
  message: GmailParsedMessage;
};

export type GmailSendResult = {
  id: string;
  threadId?: string;
  labelIds?: string[];
};

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function decodeBase64UrlUtf8(input: string): string {
  const normalized = String(input ?? "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const padLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLength);
  if (typeof Buffer !== "undefined") {
    return Buffer.from(padded, "base64").toString("utf8");
  }
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function wrapBase64(b64: string): string {
  return b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

function encodeSubjectHeader(subject: string): string {
  const clean = sanitizeEmailHeaderValue(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  return `=?UTF-8?B?${bytesToBase64(bytes)}?=`;
}

export function parseRecipientList(raw: string | null | undefined): {
  emails: string[];
  invalid: string[];
} {
  const text = String(raw ?? "").trim();
  if (!text) return { emails: [], invalid: [] };
  const parts = text
    .split(/[;,]/)
    .map((p) => sanitizeEmailHeaderValue(p))
    .filter(Boolean);
  const emails: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    // Allow "Name <email@domain.com>" as well as bare "email@domain.com"
    const angleMatch = part.match(/<([^<>]+)>/);
    const bare = angleMatch ? angleMatch[1].trim() : part;
    if (!isValidSupplierEmail(bare)) {
      invalid.push(part);
      continue;
    }
    const key = bare.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    emails.push(bare);
  }
  return { emails, invalid };
}

export function buildGmailMimeMessage(input: GmailMessageInput): string {
  const toParsed = parseRecipientList(input.to);
  if (toParsed.emails.length === 0 || toParsed.invalid.length > 0) {
    throw new GmailApiError(
      toParsed.invalid.length > 0
        ? `Invalid recipient email: ${toParsed.invalid[0]}`
        : "Enter at least one valid recipient email address.",
      "invalid_input",
    );
  }

  const ccParsed = parseRecipientList(input.cc);
  if (ccParsed.invalid.length > 0) {
    throw new GmailApiError(`Invalid Cc email: ${ccParsed.invalid[0]}`, "invalid_input");
  }

  const bccParsed = parseRecipientList(input.bcc);
  if (bccParsed.invalid.length > 0) {
    throw new GmailApiError(`Invalid Bcc email: ${bccParsed.invalid[0]}`, "invalid_input");
  }

  const fromClean = sanitizeEmailHeaderValue(input.from);
  const safeFrom = fromClean && isValidSupplierEmail(fromClean) ? fromClean : "";
  const subjectHeader = encodeSubjectHeader(input.subject || "(No subject)");
  const bodyText = String(input.bodyText ?? "").replace(/\r?\n/g, "\r\n");
  const bodyHtml = input.bodyHtml ? String(input.bodyHtml).replace(/\r?\n/g, "\r\n") : null;

  const baseHeaders = [
    ...(safeFrom ? [`From: ${safeFrom}`] : []),
    `To: ${toParsed.emails.join(", ")}`,
    ...(ccParsed.emails.length > 0 ? [`Cc: ${ccParsed.emails.join(", ")}`] : []),
    ...(bccParsed.emails.length > 0 ? [`Bcc: ${bccParsed.emails.join(", ")}`] : []),
    `Subject: ${subjectHeader}`,
    "MIME-Version: 1.0",
  ];

  if (!bodyHtml) {
    const textB64 = wrapBase64(bytesToBase64(new TextEncoder().encode(bodyText)));
    return [
      ...baseHeaders,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      textB64,
      "",
    ].join("\r\n");
  }

  const boundary = `daraven_alt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const textB64 = wrapBase64(bytesToBase64(new TextEncoder().encode(bodyText)));
  const htmlB64 = wrapBase64(bytesToBase64(new TextEncoder().encode(bodyHtml)));

  return [
    ...baseHeaders,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    textB64,
    "",
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    htmlB64,
    "",
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

export function buildGmailDraftMimeMessage(input: GmailMessageInput): string {
  // Drafts allow saving even when To is still empty; if To is provided, validate it.
  const hasTo = Boolean(String(input.to ?? "").trim());
  if (hasTo) {
    return buildGmailMimeMessage(input);
  }
  const ccParsed = parseRecipientList(input.cc);
  if (ccParsed.invalid.length > 0) {
    throw new GmailApiError(`Invalid Cc email: ${ccParsed.invalid[0]}`, "invalid_input");
  }
  const bccParsed = parseRecipientList(input.bcc);
  if (bccParsed.invalid.length > 0) {
    throw new GmailApiError(`Invalid Bcc email: ${bccParsed.invalid[0]}`, "invalid_input");
  }
  const fromClean = sanitizeEmailHeaderValue(input.from);
  const safeFrom = fromClean && isValidSupplierEmail(fromClean) ? fromClean : "";
  const subjectHeader = encodeSubjectHeader(input.subject || "(No subject)");
  const bodyText = String(input.bodyText ?? "").replace(/\r?\n/g, "\r\n");
  const bodyHtml = input.bodyHtml ? String(input.bodyHtml).replace(/\r?\n/g, "\r\n") : null;
  const baseHeaders = [
    ...(safeFrom ? [`From: ${safeFrom}`] : []),
    ...(ccParsed.emails.length > 0 ? [`Cc: ${ccParsed.emails.join(", ")}`] : []),
    ...(bccParsed.emails.length > 0 ? [`Bcc: ${bccParsed.emails.join(", ")}`] : []),
    `Subject: ${subjectHeader}`,
    "MIME-Version: 1.0",
  ];
  if (!bodyHtml) {
    const textB64 = wrapBase64(bytesToBase64(new TextEncoder().encode(bodyText)));
    return [
      ...baseHeaders,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      textB64,
      "",
    ].join("\r\n");
  }
  const boundary = `daraven_alt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const textB64 = wrapBase64(bytesToBase64(new TextEncoder().encode(bodyText)));
  const htmlB64 = wrapBase64(bytesToBase64(new TextEncoder().encode(bodyHtml)));
  return [
    ...baseHeaders,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    textB64,
    "",
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    htmlB64,
    "",
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Produces an ASCII-safe .eml filename derived from a document label or subject.
 */
export function buildEmlDraftFilename(label?: string | null, subject?: string | null): string {
  const raw = String(label || subject || "").trim();
  const ascii = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[.\-_]+|[.\-_]+$/g, "")
    .slice(0, 80)
    .replace(/[.\-_]+$/g, "");
  const safeBase = !ascii || RESERVED_WINDOWS_NAMES.test(ascii) ? "email-draft" : ascii;
  return safeBase.toLowerCase().endsWith(".eml") ? safeBase : `${safeBase}.eml`;
}

/**
 * Builds an RFC 2822 .eml draft file marked X-Unsent: 1 so desktop mail apps open it
 * directly as an editable formatted draft without requiring Google sign-in.
 */
export function buildEmlDraftDocument(input: GmailMessageInput, date: Date = new Date()): string {
  const mime = buildGmailDraftMimeMessage(input);
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  return [`X-Unsent: 1`, `Date: ${safeDate.toUTCString()}`, mime].join("\r\n");
}

/**
 * Triggers a local browser download of an RFC 2822 .eml draft file.
 */
export function downloadEmlDraft(filename: string, emlContent: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error("Draft downloads are only available in the browser.");
  }
  const safeName = buildEmlDraftFilename(filename.replace(/\.eml$/i, ""));
  const blob = new Blob([emlContent], { type: "message/rfc822;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

function getHeader(headers: GmailMessageHeader[] | undefined, name: string): string {
  if (!Array.isArray(headers)) return "";
  const target = name.toLowerCase();
  const match = headers.find((h) => String(h.name ?? "").toLowerCase() === target);
  return String(match?.value ?? "").trim();
}

function extractBodyParts(part: GmailMessagePart | undefined): {
  text: string;
  html: string | null;
} {
  if (!part) return { text: "", html: null };
  let text = "";
  let html: string | null = null;

  const visit = (node: GmailMessagePart) => {
    const mime = String(node.mimeType ?? "").toLowerCase();
    const data = node.body?.data;
    if (data && !node.filename) {
      if (mime === "text/plain" && !text) {
        text = decodeBase64UrlUtf8(data);
      } else if (mime === "text/html" && !html) {
        html = decodeBase64UrlUtf8(data);
      }
    }
    if (Array.isArray(node.parts)) {
      for (const child of node.parts) {
        visit(child);
      }
    }
  };

  visit(part);
  return { text, html };
}

export function parseGmailMessageResource(resource: GmailMessageResource): GmailParsedMessage {
  const headers = resource.payload?.headers;
  const bodies = extractBodyParts(resource.payload);
  const internalDateMs = Number(resource.internalDate ?? 0);
  const dateHeader = getHeader(headers, "Date");
  return {
    id: resource.id,
    threadId: resource.threadId ?? resource.id,
    from: getHeader(headers, "From"),
    to: getHeader(headers, "To"),
    cc: getHeader(headers, "Cc"),
    bcc: getHeader(headers, "Bcc"),
    subject: getHeader(headers, "Subject") || "(No subject)",
    date: dateHeader || (internalDateMs > 0 ? new Date(internalDateMs).toLocaleString() : ""),
    snippet: resource.snippet ?? "",
    bodyText: bodies.text || resource.snippet || "",
    bodyHtml: bodies.html,
    internalDateMs: Number.isFinite(internalDateMs) ? internalDateMs : 0,
  };
}

async function gmailRequest<T>(
  accessToken: string,
  path: string,
  options: RequestInit = {},
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  if (!accessToken || !accessToken.trim()) {
    throw new GmailApiError("Connect your Gmail account to continue.", "unauthorized", 401);
  }

  let res: Response;
  try {
    res = await fetchImpl(`${GMAIL_API_V1_BASE}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers ?? {}),
      },
    });
  } catch {
    throw new GmailApiError(
      "Could not reach Gmail right now. Check your internet connection and try again.",
      "network",
      0,
    );
  }

  if (res.status === 204) {
    return undefined as T;
  }

  if (!res.ok) {
    let providerMessage = "";
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      providerMessage = json?.error?.message?.trim() ?? "";
    } catch {
      providerMessage = (await res.text().catch(() => "")).slice(0, 180);
    }

    if (res.status === 401) {
      throw new GmailApiError(
        "Your Gmail session expired. Reconnect your Google account to continue.",
        "unauthorized",
        401,
      );
    }
    if (res.status === 403) {
      throw new GmailApiError(
        providerMessage || "Gmail permission denied. Reconnect and approve Gmail permissions.",
        "forbidden",
        403,
      );
    }
    if (res.status === 404) {
      throw new GmailApiError(providerMessage || "Gmail item was not found.", "not_found", 404);
    }
    if (res.status === 429) {
      throw new GmailApiError(
        "Gmail rate limit reached. Please wait a moment and try again.",
        "rate_limited",
        429,
      );
    }
    throw new GmailApiError(
      providerMessage || `Gmail request failed (${res.status}).`,
      "api_error",
      res.status,
    );
  }

  return (await res.json()) as T;
}

export async function fetchGmailProfile(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GmailProfile> {
  return gmailRequest<GmailProfile>(accessToken, "/profile", { method: "GET" }, fetchImpl);
}

export async function sendGmailMessage(
  accessToken: string,
  input: GmailMessageInput,
  fetchImpl: typeof fetch = fetch,
): Promise<GmailSendResult> {
  const raw = encodeBase64UrlUtf8(buildGmailMimeMessage(input));
  return gmailRequest<GmailSendResult>(
    accessToken,
    "/messages/send",
    {
      method: "POST",
      body: JSON.stringify({ raw }),
    },
    fetchImpl,
  );
}

export async function createGmailDraft(
  accessToken: string,
  input: GmailMessageInput,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string; message?: { id?: string; threadId?: string } }> {
  const raw = encodeBase64UrlUtf8(buildGmailDraftMimeMessage(input));
  return gmailRequest(
    accessToken,
    "/drafts",
    {
      method: "POST",
      body: JSON.stringify({ message: { raw } }),
    },
    fetchImpl,
  );
}

export async function updateGmailDraft(
  accessToken: string,
  draftId: string,
  input: GmailMessageInput,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string; message?: { id?: string; threadId?: string } }> {
  const raw = encodeBase64UrlUtf8(buildGmailDraftMimeMessage(input));
  return gmailRequest(
    accessToken,
    `/drafts/${encodeURIComponent(draftId)}`,
    {
      method: "PUT",
      body: JSON.stringify({ id: draftId, message: { raw } }),
    },
    fetchImpl,
  );
}

export async function sendGmailDraft(
  accessToken: string,
  draftId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GmailSendResult> {
  return gmailRequest<GmailSendResult>(
    accessToken,
    "/drafts/send",
    {
      method: "POST",
      body: JSON.stringify({ id: draftId }),
    },
    fetchImpl,
  );
}

export async function deleteGmailDraft(
  accessToken: string,
  draftId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  await gmailRequest<void>(
    accessToken,
    `/drafts/${encodeURIComponent(draftId)}`,
    { method: "DELETE" },
    fetchImpl,
  );
}

export async function getGmailDraft(
  accessToken: string,
  draftId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GmailDraftSummary> {
  const data = await gmailRequest<{ id: string; message: GmailMessageResource }>(
    accessToken,
    `/drafts/${encodeURIComponent(draftId)}?format=full`,
    { method: "GET" },
    fetchImpl,
  );
  return {
    draftId: data.id,
    message: parseGmailMessageResource(data.message),
  };
}

export async function listGmailDrafts(
  accessToken: string,
  maxResults = 15,
  fetchImpl: typeof fetch = fetch,
): Promise<GmailDraftSummary[]> {
  const list = await gmailRequest<{ drafts?: { id: string }[] }>(
    accessToken,
    `/drafts?maxResults=${Math.min(50, Math.max(1, maxResults))}`,
    { method: "GET" },
    fetchImpl,
  );
  const items = list.drafts ?? [];
  if (items.length === 0) return [];
  const results = await Promise.all(
    items.map((item) => getGmailDraft(accessToken, item.id, fetchImpl)),
  );
  return results.sort((a, b) => b.message.internalDateMs - a.message.internalDateMs);
}

export async function getGmailMessage(
  accessToken: string,
  messageId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GmailParsedMessage> {
  const data = await gmailRequest<GmailMessageResource>(
    accessToken,
    `/messages/${encodeURIComponent(messageId)}?format=full`,
    { method: "GET" },
    fetchImpl,
  );
  return parseGmailMessageResource(data);
}

export async function listGmailSentMessages(
  accessToken: string,
  maxResults = 15,
  fetchImpl: typeof fetch = fetch,
): Promise<GmailParsedMessage[]> {
  const list = await gmailRequest<{ messages?: { id: string }[] }>(
    accessToken,
    `/messages?labelIds=SENT&maxResults=${Math.min(50, Math.max(1, maxResults))}`,
    { method: "GET" },
    fetchImpl,
  );
  const items = list.messages ?? [];
  if (items.length === 0) return [];
  const results = await Promise.all(
    items.map((item) => getGmailMessage(accessToken, item.id, fetchImpl)),
  );
  return results.sort((a, b) => b.internalDateMs - a.internalDateMs);
}
