// Captures the original Error out-of-band so server.ts can recover the stack
// when h3 has already swallowed the throw into a generic 500 Response.

let lastCapturedError: { error: unknown; at: number } | undefined;
const TTL_MS = 5_000;

const ABORT_MESSAGE_RE = /^(?:(?:the\s+(?:request|operation)\s+was|request)\s+)?aborted\.?$/i;

function isAbortErrorNode(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: unknown; message?: unknown; code?: unknown };
  const name = typeof candidate.name === "string" ? candidate.name : "";
  const message = typeof candidate.message === "string" ? candidate.message.trim() : "";
  const code = typeof candidate.code === "string" ? candidate.code : "";

  if (code === "ERR_STREAM_PREMATURE_CLOSE" || code === "ABORT_ERR") return true;
  if (ABORT_MESSAGE_RE.test(message)) return true;
  if (name === "AbortError" && (!message || /abort/i.test(message))) return true;
  return false;
}

export function isRequestAbortError(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < CAUSE_DEPTH_LIMIT && current != null; depth++) {
    if (seen.has(current)) break;
    seen.add(current);
    if (isAbortErrorNode(current)) return true;
    if (typeof current !== "object" || !("cause" in current)) break;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function record(error: unknown) {
  if (isRequestAbortError(error)) return;
  lastCapturedError = { error, at: Date.now() };
}

// h3's HTTPError serializes to {"status":500,"unhandled":true,"message":"HTTPError"} —
// no stack, no cause — so a plain console.error(error) reaches the log pipeline with
// the failure detail stripped. Expand Error-like args into a string that keeps the
// message, stack, and the full cause chain.
const CAUSE_DEPTH_LIMIT = 5;
const DESCRIPTION_LENGTH_LIMIT = 8_000;

export function describeError(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < CAUSE_DEPTH_LIMIT && current != null; depth++) {
    if (!(current instanceof Error)) {
      parts.push(typeof current === "string" ? current : safeStringify(current));
      break;
    }
    const label = depth === 0 ? "" : "caused by: ";
    const status = describeStatus(current);
    parts.push(`${label}${current.stack ?? `${current.name}: ${current.message}`}${status}`);
    current = current.cause;
  }
  return parts.join("\n").slice(0, DESCRIPTION_LENGTH_LIMIT);
}

function describeStatus(error: Error): string {
  const { status, statusCode } = error as { status?: unknown; statusCode?: unknown };
  const value = status ?? statusCode;
  return typeof value === "number" ? ` (status ${value})` : "";
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function isErrorLike(value: unknown): value is Error {
  return value instanceof Error;
}

const INSTALL_FLAG = Symbol.for("daraven.errorCaptureInstalled");
const globalScope = globalThis as typeof globalThis & { [INSTALL_FLAG]?: boolean };

if (!globalScope[INSTALL_FLAG]) {
  globalScope[INSTALL_FLAG] = true;

  // Wrap console.error so errors logged by any layer — including h3's internal
  // unhandled-error logging, which this file cannot hook directly — are both
  // recorded for consumeLastCapturedError and expanded before serialization.
  const originalConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    if (
      args.length > 0 &&
      (isRequestAbortError(args[0]) ||
        (args.length === 2 && typeof args[0] === "string" && isRequestAbortError(args[1])))
    ) {
      return;
    }
    const expanded = args.map((arg) => {
      if (!isErrorLike(arg)) return arg;
      record(arg);
      return describeError(arg);
    });
    originalConsoleError(...expanded);
  };

  if (typeof globalThis.addEventListener === "function") {
    globalThis.addEventListener("error", (event) => record((event as ErrorEvent).error ?? event));
    globalThis.addEventListener("unhandledrejection", (event) =>
      record((event as PromiseRejectionEvent).reason),
    );
  }
}

export function consumeLastCapturedError(): unknown {
  if (!lastCapturedError) return undefined;
  if (Date.now() - lastCapturedError.at > TTL_MS) {
    lastCapturedError = undefined;
    return undefined;
  }
  const { error } = lastCapturedError;
  lastCapturedError = undefined;
  return error;
}
