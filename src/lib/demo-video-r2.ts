export const DEMO_VIDEOS_PATH_PREFIX = "/demo-videos/";
export const DEMO_VIDEOS_R2_PREFIX = "demo-videos/";
export const DEMO_VIDEOS_R2_BINDING_NAME = "DEMO_VIDEOS_BUCKET";

const ALLOWED_VIDEO_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(?:mp4|webm)$/i;
const VIDEO_EXTENSION_RE = /\.(?:mp4|webm)$/i;
const ENCODED_TRAVERSAL_RE = /%2e|%2f|%5c|%00/i;
const CACHE_CONTROL_VIDEO = "public, max-age=86400, stale-while-revalidate=604800";
const ALLOWED_FALLBACK_RESPONSE_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "etag",
  "last-modified",
  "cache-control",
] as const;

export interface R2RangeOption {
  offset: number;
  length: number;
}

export interface R2ObjectLike {
  size: number;
  etag?: string;
  httpEtag?: string;
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
  };
}

export interface R2ObjectBodyLike extends R2ObjectLike {
  body: ReadableStream<Uint8Array>;
}

export interface R2BucketLike {
  head?: (key: string) => Promise<R2ObjectLike | null>;
  get: (
    key: string,
    options?: { range?: R2RangeOption },
  ) => Promise<R2ObjectBodyLike | R2ObjectLike | null>;
}

export interface DemoVideoEnv {
  DEMO_VIDEOS_BUCKET?: R2BucketLike;
  DEMO_VIDEOS_PUBLIC_BASE_URL?: string;
}

export interface DemoVideoHandlerOptions {
  fetchImpl?: typeof fetch;
}

export interface ParsedByteRange {
  start: number;
  end: number;
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isR2BucketLike(value: unknown): value is R2BucketLike {
  return isObjectRecord(value) && typeof value.get === "function";
}

function readStringEnv(source: unknown, key: string): string | undefined {
  if (!isObjectRecord(source)) return undefined;
  const value = source[key];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function readGlobalEnv(): unknown {
  return (globalThis as { __env__?: unknown }).__env__;
}

export function readDemoVideoEnv(env?: unknown): DemoVideoEnv {
  const globalEnv = readGlobalEnv();
  const processEnv = typeof process !== "undefined" ? process.env : undefined;

  let bucket: R2BucketLike | undefined;
  if (isObjectRecord(env) && isR2BucketLike(env[DEMO_VIDEOS_R2_BINDING_NAME])) {
    bucket = env[DEMO_VIDEOS_R2_BINDING_NAME] as R2BucketLike;
  } else if (isObjectRecord(globalEnv) && isR2BucketLike(globalEnv[DEMO_VIDEOS_R2_BINDING_NAME])) {
    bucket = globalEnv[DEMO_VIDEOS_R2_BINDING_NAME] as R2BucketLike;
  }

  const publicBaseUrl =
    readStringEnv(env, "DEMO_VIDEOS_PUBLIC_BASE_URL") ??
    readStringEnv(globalEnv, "DEMO_VIDEOS_PUBLIC_BASE_URL") ??
    readStringEnv(processEnv, "DEMO_VIDEOS_PUBLIC_BASE_URL");

  return {
    DEMO_VIDEOS_BUCKET: bucket,
    DEMO_VIDEOS_PUBLIC_BASE_URL: publicBaseUrl,
  };
}

export function getVideoContentType(filename: string): string {
  return filename.toLowerCase().endsWith(".webm") ? "video/webm" : "video/mp4";
}

export type DemoVideoPathClassification =
  | { kind: "not-demo-path" }
  | { kind: "static-asset" }
  | { kind: "blocked" }
  | { kind: "video"; filename: string };

export function classifyDemoVideoPath(pathname: string): DemoVideoPathClassification {
  if (!pathname.startsWith(DEMO_VIDEOS_PATH_PREFIX)) {
    return { kind: "not-demo-path" };
  }

  const rawRest = pathname.slice(DEMO_VIDEOS_PATH_PREFIX.length);
  if (!rawRest) {
    return { kind: "blocked" };
  }

  if (rawRest.includes("\\") || ENCODED_TRAVERSAL_RE.test(rawRest)) {
    return { kind: "blocked" };
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawRest);
  } catch {
    return { kind: "blocked" };
  }

  if (
    !decoded ||
    decoded.includes("\0") ||
    decoded.includes("\\") ||
    decoded.includes("..") ||
    decoded.startsWith(".")
  ) {
    return { kind: "blocked" };
  }

  if (decoded.includes("/")) {
    // Reject nested folders under /demo-videos/ (e.g. /demo-videos/private/clip.mp4)
    return { kind: "blocked" };
  }

  if (ALLOWED_VIDEO_FILENAME_RE.test(decoded)) {
    return { kind: "video", filename: decoded };
  }

  // Block hidden/ambiguous video-like names while letting posters (.jpg), captions (.vtt),
  // and chapters (.json) pass through to Workers Static Assets.
  if (VIDEO_EXTENSION_RE.test(decoded)) {
    return { kind: "blocked" };
  }

  return { kind: "static-asset" };
}

export function extractDemoVideoFilename(pathname: string): string | null {
  const result = classifyDemoVideoPath(pathname);
  return result.kind === "video" ? result.filename : null;
}

function isDisallowedHostname(rawHostname: string): boolean {
  const hostname = rawHostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname) return true;
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname === "0.0.0.0" ||
    hostname === "::1" ||
    hostname === "::"
  ) {
    return true;
  }

  // IPv6 private / link-local / unique-local ranges
  if (hostname.includes(":")) {
    if (
      hostname.startsWith("fc") ||
      hostname.startsWith("fd") ||
      hostname.startsWith("fe80:") ||
      hostname.startsWith("::ffff:")
    ) {
      return true;
    }
    return false;
  }

  // IPv4 literal checks for loopback, private RFC1918, link-local / metadata, carrier-grade NAT
  const ipv4Match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4Match) return false;

  const octets = ipv4Match.slice(1).map((part) => Number.parseInt(part, 10));
  if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;

  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;

  return false;
}

export function validateFallbackBaseUrl(rawUrl: string | undefined): URL | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.search || parsed.hash) return null;
  if (isDisallowedHostname(parsed.hostname)) return null;

  return parsed;
}

export function parseByteRange(
  rangeHeader: string | null,
  totalSize: number,
): ParsedByteRange | "invalid" | null {
  if (!rangeHeader) return null;
  if (!Number.isFinite(totalSize) || totalSize <= 0) return "invalid";

  const trimmed = rangeHeader.trim();
  const match = trimmed.match(/^bytes=(\d*)-(\d*)$/i);
  if (!match) return "invalid";

  const [, startRaw, endRaw] = match;
  if (!startRaw && !endRaw) return "invalid";

  if (!startRaw) {
    const suffixLength = Number.parseInt(endRaw, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return "invalid";
    const start = Math.max(0, totalSize - suffixLength);
    return { start, end: totalSize - 1 };
  }

  const start = Number.parseInt(startRaw, 10);
  if (!Number.isFinite(start) || start < 0 || start >= totalSize) return "invalid";

  if (!endRaw) {
    return { start, end: totalSize - 1 };
  }

  const parsedEnd = Number.parseInt(endRaw, 10);
  if (!Number.isFinite(parsedEnd) || parsedEnd < start) return "invalid";

  return { start, end: Math.min(parsedEnd, totalSize - 1) };
}

function buildBaseVideoHeaders(filename: string, object: R2ObjectLike): Headers {
  const headers = new Headers();
  headers.set("content-type", object.httpMetadata?.contentType || getVideoContentType(filename));
  headers.set("accept-ranges", "bytes");
  headers.set("cache-control", object.httpMetadata?.cacheControl || CACHE_CONTROL_VIDEO);
  headers.set("x-content-type-options", "nosniff");

  const etag = object.httpEtag || object.etag;
  if (etag) {
    headers.set("etag", etag);
  }
  return headers;
}

function matchesIfNoneMatch(ifNoneMatch: string | null, etag: string | undefined): boolean {
  if (!ifNoneMatch || !etag) return false;
  const normalizedTarget = etag.replace(/^W\//i, "").trim();
  return ifNoneMatch.split(",").some((candidate) => {
    const value = candidate.trim();
    if (value === "*") return true;
    return value.replace(/^W\//i, "").trim() === normalizedTarget;
  });
}

function hasReadableBody(object: R2ObjectLike | R2ObjectBodyLike): object is R2ObjectBodyLike {
  return "body" in object && object.body !== undefined && object.body !== null;
}

function buildPlainResponse(status: number, message: string, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set("content-type", "text/plain; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  return new Response(message, { status, headers });
}

async function tryServeFromR2(
  request: Request,
  bucket: R2BucketLike,
  filename: string,
): Promise<Response | null> {
  const key = `${DEMO_VIDEOS_R2_PREFIX}${filename}`;
  const isHead = request.method === "HEAD";
  const rangeHeader = request.headers.get("range");
  const ifNoneMatch = request.headers.get("if-none-match");

  try {
    if (isHead) {
      const meta = bucket.head ? await bucket.head(key) : await bucket.get(key);
      if (!meta) return null;
      if (hasReadableBody(meta)) {
        await meta.body.cancel().catch(() => {});
      }
      const headers = buildBaseVideoHeaders(filename, meta);
      headers.set("content-length", String(meta.size));
      if (matchesIfNoneMatch(ifNoneMatch, headers.get("etag") ?? undefined)) {
        return new Response(null, { status: 304, headers });
      }
      return new Response(null, { status: 200, headers });
    }

    if (rangeHeader) {
      const meta = bucket.head ? await bucket.head(key) : await bucket.get(key);
      if (!meta) return null;
      if (hasReadableBody(meta)) {
        await meta.body.cancel().catch(() => {});
      }

      const parsedRange = parseByteRange(rangeHeader, meta.size);
      if (parsedRange === "invalid") {
        const headers = buildBaseVideoHeaders(filename, meta);
        headers.set("content-range", `bytes */${meta.size}`);
        return new Response(null, { status: 416, headers });
      }

      if (parsedRange) {
        const length = parsedRange.end - parsedRange.start + 1;
        const partial = await bucket.get(key, {
          range: { offset: parsedRange.start, length },
        });
        if (!partial || !hasReadableBody(partial)) return null;

        const headers = buildBaseVideoHeaders(filename, partial);
        headers.set("content-range", `bytes ${parsedRange.start}-${parsedRange.end}/${meta.size}`);
        headers.set("content-length", String(length));
        return new Response(partial.body, { status: 206, headers });
      }
    }

    const object = await bucket.get(key);
    if (!object || !hasReadableBody(object)) return null;

    const headers = buildBaseVideoHeaders(filename, object);
    headers.set("content-length", String(object.size));
    if (matchesIfNoneMatch(ifNoneMatch, headers.get("etag") ?? undefined)) {
      await object.body.cancel().catch(() => {});
      return new Response(null, { status: 304, headers });
    }

    return new Response(object.body, { status: 200, headers });
  } catch (error) {
    console.error(
      "[demo-video-r2] R2 read failed:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

async function tryServeFromFallbackUrl(
  request: Request,
  rawBaseUrl: string | undefined,
  filename: string,
  fetchImpl: typeof fetch,
): Promise<Response | null> {
  const baseUrl = validateFallbackBaseUrl(rawBaseUrl);
  if (!baseUrl) return null;

  const trimmedBasePath = baseUrl.pathname.replace(/\/+$/, "");
  const targetUrl = new URL(`${trimmedBasePath}/${encodeURIComponent(filename)}`, baseUrl.origin);
  if (targetUrl.origin !== baseUrl.origin) return null;

  const upstreamHeaders = new Headers();
  for (const headerName of ["range", "if-none-match", "if-modified-since"] as const) {
    const value = request.headers.get(headerName);
    if (value) upstreamHeaders.set(headerName, value);
  }

  try {
    const upstream = await fetchImpl(targetUrl.toString(), {
      method: request.method,
      headers: upstreamHeaders,
      redirect: "manual",
    });

    if (upstream.status === 404) {
      await upstream.body?.cancel().catch(() => {});
      return null;
    }

    // Refuse unexpected redirects or upstream errors rather than bouncing to another host.
    if (upstream.status !== 200 && upstream.status !== 206 && upstream.status !== 304) {
      await upstream.body?.cancel().catch(() => {});
      return null;
    }

    const responseHeaders = new Headers();
    for (const headerName of ALLOWED_FALLBACK_RESPONSE_HEADERS) {
      const value = upstream.headers.get(headerName);
      if (value) responseHeaders.set(headerName, value);
    }
    if (!responseHeaders.has("content-type")) {
      responseHeaders.set("content-type", getVideoContentType(filename));
    }
    if (!responseHeaders.has("accept-ranges")) {
      responseHeaders.set("accept-ranges", "bytes");
    }
    if (!responseHeaders.has("cache-control")) {
      responseHeaders.set("cache-control", CACHE_CONTROL_VIDEO);
    }
    responseHeaders.set("x-content-type-options", "nosniff");

    if (request.method === "HEAD" || upstream.status === 304) {
      await upstream.body?.cancel().catch(() => {});
      return new Response(null, { status: upstream.status, headers: responseHeaders });
    }

    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    console.error(
      "[demo-video-r2] Fallback video fetch failed:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

export async function handleDemoVideoRequest(
  request: Request,
  env?: unknown,
  options: DemoVideoHandlerOptions = {},
): Promise<Response | null> {
  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return null;
  }

  const classification = classifyDemoVideoPath(pathname);
  if (classification.kind === "not-demo-path" || classification.kind === "static-asset") {
    return null;
  }

  if (classification.kind === "blocked") {
    return buildPlainResponse(403, "Forbidden");
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return buildPlainResponse(405, "Method Not Allowed", { allow: "GET, HEAD" });
  }

  const resolvedEnv = readDemoVideoEnv(env);
  if (resolvedEnv.DEMO_VIDEOS_BUCKET) {
    const r2Response = await tryServeFromR2(
      request,
      resolvedEnv.DEMO_VIDEOS_BUCKET,
      classification.filename,
    );
    if (r2Response) return r2Response;
  }

  if (resolvedEnv.DEMO_VIDEOS_PUBLIC_BASE_URL) {
    const fallbackResponse = await tryServeFromFallbackUrl(
      request,
      resolvedEnv.DEMO_VIDEOS_PUBLIC_BASE_URL,
      classification.filename,
      options.fetchImpl ?? fetch,
    );
    if (fallbackResponse) return fallbackResponse;
  }

  return buildPlainResponse(404, "Demo video not found");
}
