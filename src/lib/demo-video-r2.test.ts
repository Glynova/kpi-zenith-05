import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyDemoVideoPath,
  extractDemoVideoFilename,
  handleDemoVideoRequest,
  parseByteRange,
  type R2BucketLike,
  validateFallbackBaseUrl,
} from "./demo-video-r2";

function createMockStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function createMockR2Bucket(files: Record<string, { bytes: Uint8Array; etag?: string }>): {
  bucket: R2BucketLike;
  headCalls: string[];
  getCalls: Array<{ key: string; offset?: number; length?: number }>;
} {
  const headCalls: string[] = [];
  const getCalls: Array<{ key: string; offset?: number; length?: number }> = [];

  const bucket: R2BucketLike = {
    async head(key: string) {
      headCalls.push(key);
      const entry = files[key];
      if (!entry) return null;
      return {
        size: entry.bytes.byteLength,
        httpEtag: entry.etag ?? '"etag-demo"',
        httpMetadata: {
          contentType: key.endsWith(".webm") ? "video/webm" : "video/mp4",
        },
      };
    },
    async get(key: string, options?: { range?: { offset: number; length: number } }) {
      getCalls.push({
        key,
        offset: options?.range?.offset,
        length: options?.range?.length,
      });
      const entry = files[key];
      if (!entry) return null;

      const slice = options?.range
        ? entry.bytes.slice(options.range.offset, options.range.offset + options.range.length)
        : entry.bytes;

      return {
        size: entry.bytes.byteLength,
        httpEtag: entry.etag ?? '"etag-demo"',
        httpMetadata: {
          contentType: key.endsWith(".webm") ? "video/webm" : "video/mp4",
        },
        body: createMockStream(slice),
      };
    },
  };

  return { bucket, headCalls, getCalls };
}

afterEach(() => {
  delete (globalThis as { __env__?: unknown }).__env__;
  vi.restoreAllMocks();
});

describe("classifyDemoVideoPath / extractDemoVideoFilename", () => {
  it("accepts valid single-segment MP4 and WebM filenames", () => {
    expect(extractDemoVideoFilename("/demo-videos/payroll-tutorial-mobile.mp4")).toBe(
      "payroll-tutorial-mobile.mp4",
    );
    expect(extractDemoVideoFilename("/demo-videos/daraven-tutorial-desktop.webm")).toBe(
      "daraven-tutorial-desktop.webm",
    );
    expect(extractDemoVideoFilename("/demo-videos/Staff_Demo.2026.MP4")).toBe(
      "Staff_Demo.2026.MP4",
    );
  });

  it("lets small static assets and unrelated routes pass through", () => {
    expect(classifyDemoVideoPath("/demo-videos/poster-desktop.jpg")).toEqual({
      kind: "static-asset",
    });
    expect(classifyDemoVideoPath("/demo-videos/payroll-captions-mobile.vtt")).toEqual({
      kind: "static-asset",
    });
    expect(classifyDemoVideoPath("/demo-videos/chapters-tablet.json")).toEqual({
      kind: "static-asset",
    });
    expect(classifyDemoVideoPath("/pricing")).toEqual({ kind: "not-demo-path" });
  });

  it("blocks traversal, nested folders, private prefixes, and hidden video names", () => {
    const blocked = [
      "/demo-videos/",
      "/demo-videos/../secret.mp4",
      "/demo-videos/%2e%2e/secret.mp4",
      "/demo-videos/private/payroll.mp4",
      "/demo-videos/folder%2fclip.mp4",
      "/demo-videos/folder\\clip.mp4",
      "/demo-videos/folder%5cclip.mp4",
      "/demo-videos/.hidden.mp4",
      "/demo-videos/a..b.mp4",
      "/demo-videos/clip%00.mp4",
    ];
    for (const path of blocked) {
      expect(classifyDemoVideoPath(path)).toEqual({ kind: "blocked" });
      expect(extractDemoVideoFilename(path)).toBeNull();
    }
  });
});

describe("validateFallbackBaseUrl", () => {
  it("allows valid public HTTPS base URLs", () => {
    expect(validateFallbackBaseUrl("https://media.daraven.com/demo-videos")?.toString()).toBe(
      "https://media.daraven.com/demo-videos",
    );
    expect(validateFallbackBaseUrl("https://pub-12345.r2.dev/")?.origin).toBe(
      "https://pub-12345.r2.dev",
    );
  });

  it("rejects insecure schemes, credentials, queries, and internal/loopback hosts", () => {
    const rejected = [
      undefined,
      "",
      "http://media.daraven.com/demo-videos",
      "https://user:pass@media.daraven.com/demo-videos",
      "https://media.daraven.com/demo-videos?token=1",
      "https://media.daraven.com/demo-videos#frag",
      "https://localhost/demo-videos",
      "https://127.0.0.1/demo-videos",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.5/demo-videos",
      "https://172.16.0.9/demo-videos",
      "https://192.168.1.20/demo-videos",
      "https://[::1]/demo-videos",
      "https://bucket.internal/demo-videos",
      "not-a-url",
    ];
    for (const raw of rejected) {
      expect(validateFallbackBaseUrl(raw)).toBeNull();
    }
  });
});

describe("parseByteRange", () => {
  it("parses standard single byte ranges and clamps end", () => {
    expect(parseByteRange("bytes=0-3", 10)).toEqual({ start: 0, end: 3 });
    expect(parseByteRange("bytes=5-", 10)).toEqual({ start: 5, end: 9 });
    expect(parseByteRange("bytes=-4", 10)).toEqual({ start: 6, end: 9 });
    expect(parseByteRange("bytes=8-999", 10)).toEqual({ start: 8, end: 9 });
    expect(parseByteRange(null, 10)).toBeNull();
  });

  it("rejects unsatisfiable, negative, malformed, and multi-range headers", () => {
    expect(parseByteRange("bytes=10-12", 10)).toBe("invalid");
    expect(parseByteRange("bytes=5-3", 10)).toBe("invalid");
    expect(parseByteRange("bytes=-0", 10)).toBe("invalid");
    expect(parseByteRange("bytes=0-1,2-3", 10)).toBe("invalid");
    expect(parseByteRange("items=0-3", 10)).toBe("invalid");
  });
});

describe("handleDemoVideoRequest", () => {
  const sampleBytes = new TextEncoder().encode("0123456789ABCDEF");

  it("returns null for non-video assets and app routes", async () => {
    expect(
      await handleDemoVideoRequest(
        new Request("https://daraven.com/demo-videos/payroll-poster-desktop.jpg"),
      ),
    ).toBeNull();
    expect(await handleDemoVideoRequest(new Request("https://daraven.com/dashboard"))).toBeNull();
  });

  it("returns 403 for blocked paths and 405 for unsafe methods", async () => {
    const blocked = await handleDemoVideoRequest(
      new Request("https://daraven.com/demo-videos/private/secret.mp4"),
    );
    expect(blocked?.status).toBe(403);

    const methodNotAllowed = await handleDemoVideoRequest(
      new Request("https://daraven.com/demo-videos/payroll-tutorial-mobile.mp4", {
        method: "POST",
      }),
    );
    expect(methodNotAllowed?.status).toBe(405);
    expect(methodNotAllowed?.headers.get("allow")).toBe("GET, HEAD");
  });

  it("serves full 200, partial 206, 416, HEAD, and 304 responses from R2 binding", async () => {
    const { bucket, headCalls, getCalls } = createMockR2Bucket({
      "demo-videos/payroll-tutorial-mobile.mp4": { bytes: sampleBytes, etag: '"abc123"' },
    });

    const full = await handleDemoVideoRequest(
      new Request("https://daraven.com/demo-videos/payroll-tutorial-mobile.mp4"),
      { DEMO_VIDEOS_BUCKET: bucket },
    );
    expect(full?.status).toBe(200);
    expect(full?.headers.get("content-type")).toBe("video/mp4");
    expect(full?.headers.get("accept-ranges")).toBe("bytes");
    expect(full?.headers.get("content-length")).toBe("16");
    expect(full?.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await full?.text()).toBe("0123456789ABCDEF");

    const partial = await handleDemoVideoRequest(
      new Request("https://daraven.com/demo-videos/payroll-tutorial-mobile.mp4", {
        headers: { range: "bytes=4-9" },
      }),
      { DEMO_VIDEOS_BUCKET: bucket },
    );
    expect(partial?.status).toBe(206);
    expect(partial?.headers.get("content-range")).toBe("bytes 4-9/16");
    expect(partial?.headers.get("content-length")).toBe("6");
    expect(await partial?.text()).toBe("456789");
    expect(getCalls[1]).toEqual({
      key: "demo-videos/payroll-tutorial-mobile.mp4",
      offset: 4,
      length: 6,
    });

    const unsatisfiable = await handleDemoVideoRequest(
      new Request("https://daraven.com/demo-videos/payroll-tutorial-mobile.mp4", {
        headers: { range: "bytes=99-120" },
      }),
      { DEMO_VIDEOS_BUCKET: bucket },
    );
    expect(unsatisfiable?.status).toBe(416);
    expect(unsatisfiable?.headers.get("content-range")).toBe("bytes */16");

    const head = await handleDemoVideoRequest(
      new Request("https://daraven.com/demo-videos/payroll-tutorial-mobile.mp4", {
        method: "HEAD",
      }),
      { DEMO_VIDEOS_BUCKET: bucket },
    );
    expect(head?.status).toBe(200);
    expect(head?.headers.get("content-length")).toBe("16");
    expect(await head?.text()).toBe("");
    expect(headCalls.length).toBeGreaterThanOrEqual(3);

    const notModified = await handleDemoVideoRequest(
      new Request("https://daraven.com/demo-videos/payroll-tutorial-mobile.mp4", {
        headers: { "if-none-match": '"abc123"' },
      }),
      { DEMO_VIDEOS_BUCKET: bucket },
    );
    expect(notModified?.status).toBe(304);
  });

  it("reads R2 binding from globalThis.__env__ when env argument is omitted", async () => {
    const { bucket } = createMockR2Bucket({
      "demo-videos/daraven-tutorial-desktop.webm": { bytes: sampleBytes },
    });
    (globalThis as { __env__?: unknown }).__env__ = { DEMO_VIDEOS_BUCKET: bucket };

    const res = await handleDemoVideoRequest(
      new Request("https://daraven.com/demo-videos/daraven-tutorial-desktop.webm"),
    );
    expect(res?.status).toBe(200);
    expect(res?.headers.get("content-type")).toBe("video/webm");
  });

  it("falls back to validated HTTPS public URL on R2 miss and refuses redirects", async () => {
    const { bucket } = createMockR2Bucket({});
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response("partial", {
        status: 206,
        headers: {
          "content-type": "video/mp4",
          "content-range": "bytes 0-6/16",
          "content-length": "7",
          "set-cookie": "should-not-leak=1",
        },
      }),
    );

    const fallbackRes = await handleDemoVideoRequest(
      new Request("https://daraven.com/demo-videos/payroll-tutorial-mobile.mp4", {
        headers: { range: "bytes=0-6" },
      }),
      {
        DEMO_VIDEOS_BUCKET: bucket,
        DEMO_VIDEOS_PUBLIC_BASE_URL: "https://media.daraven.com/demo-videos",
      },
      { fetchImpl: fetchMock },
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe("https://media.daraven.com/demo-videos/payroll-tutorial-mobile.mp4");
    expect(calledInit?.redirect).toBe("manual");
    expect(fallbackRes?.status).toBe(206);
    expect(fallbackRes?.headers.get("content-range")).toBe("bytes 0-6/16");
    expect(fallbackRes?.headers.get("set-cookie")).toBeNull();
    expect(await fallbackRes?.text()).toBe("partial");

    const redirectFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "https://evil.example/a.mp4" } }),
      );
    const refusedRedirect = await handleDemoVideoRequest(
      new Request("https://daraven.com/demo-videos/payroll-tutorial-mobile.mp4"),
      { DEMO_VIDEOS_PUBLIC_BASE_URL: "https://media.daraven.com/demo-videos" },
      { fetchImpl: redirectFetch },
    );
    expect(refusedRedirect?.status).toBe(404);
  });

  it("returns 404 when neither R2 nor fallback URL serves the video", async () => {
    const res = await handleDemoVideoRequest(
      new Request("https://daraven.com/demo-videos/missing-video.mp4"),
      {},
    );
    expect(res?.status).toBe(404);
    expect(res?.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
