import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";

const VALID_PORT_RE = /^\d+$/;
const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
]);
const STATIC_MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/vnd.microsoft.icon",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".vtt": "text/vtt; charset=utf-8",
  ".webm": "video/webm",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".xml": "application/xml; charset=utf-8",
};

export function parseStartArgs(argv = process.argv.slice(2)) {
  let port;
  let host;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;

    if (arg === "--port" || arg === "-p") {
      const next = argv[i + 1];
      if (next && VALID_PORT_RE.test(next)) {
        port = next;
        i += 1;
      }
      continue;
    }
    if (arg.startsWith("--port=")) {
      const val = arg.slice("--port=".length);
      if (VALID_PORT_RE.test(val)) port = val;
      continue;
    }

    if (arg === "--host" || arg === "-H") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) {
        host = next;
        i += 1;
      }
      continue;
    }
    if (arg.startsWith("--host=")) {
      const val = arg.slice("--host=".length);
      if (val) host = val;
    }
  }

  return { port, host };
}

export function resolveListenPort(env = process.env, options = {}) {
  const { cliPort, portInUse } = options;

  if (cliPort && VALID_PORT_RE.test(cliPort)) {
    return cliPort;
  }
  if (env.NITRO_PORT && VALID_PORT_RE.test(env.NITRO_PORT)) {
    return env.NITRO_PORT;
  }

  // When PORT is probed live at startup:
  // - If PORT is free (portInUse === false), bind PORT directly (standard Cloud Run without nginx),
  //   even if base-image DEFAULT_APP_PORT or NGINX_PORT env vars happen to be present.
  // - If PORT is already occupied (portInUse === true, e.g. nginx reverse proxy on 8080),
  //   bind DEFAULT_APP_PORT (3000) so nginx can proxy upstream traffic to it.
  if (portInUse === false && env.PORT && VALID_PORT_RE.test(env.PORT)) {
    return env.PORT;
  }
  if (portInUse === true) {
    if (env.DEFAULT_APP_PORT && VALID_PORT_RE.test(env.DEFAULT_APP_PORT)) {
      return env.DEFAULT_APP_PORT;
    }
    return "3000";
  }

  // Fallback for synchronous callers/tests without a live socket probe.
  if (env.DEFAULT_APP_PORT && VALID_PORT_RE.test(env.DEFAULT_APP_PORT)) {
    return env.DEFAULT_APP_PORT;
  }
  if (env.NGINX_PORT && env.PORT && env.NGINX_PORT === env.PORT) {
    return "3000";
  }
  if (env.PORT && VALID_PORT_RE.test(env.PORT)) {
    return env.PORT;
  }
  return "3000";
}

export async function isPortOccupied(port, host = "0.0.0.0") {
  const numericPort = Number(port);
  if (!Number.isInteger(numericPort) || numericPort <= 0 || numericPort > 65535) {
    return false;
  }

  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.unref();
    probe.once("error", (err) => {
      const code = err && typeof err === "object" ? err.code : undefined;
      resolve(code === "EADDRINUSE" || code === "EACCES");
    });
    probe.listen({ port: numericPort, host }, () => {
      probe.close(() => resolve(false));
    });
  });
}

function resolveOutputDir() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRootCandidate = path.resolve(scriptDir, "..", ".output");
  if (fs.existsSync(repoRootCandidate)) {
    return repoRootCandidate;
  }
  return path.resolve(process.cwd(), ".output");
}

function resolveServerEntryPath() {
  return path.resolve(resolveOutputDir(), "server/index.mjs");
}

function readNitroPreset(outputDir) {
  try {
    const nitroJsonPath = path.resolve(outputDir, "nitro.json");
    if (!fs.existsSync(nitroJsonPath)) return "";
    const parsed = JSON.parse(fs.readFileSync(nitroJsonPath, "utf8"));
    return typeof parsed?.preset === "string" ? parsed.preset : "";
  } catch {
    return "";
  }
}

function resolveSafeStaticFile(publicDir, rawPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }
  if (!decoded.startsWith("/") || decoded.includes("\0") || decoded.includes("\\")) {
    return null;
  }
  const segments = decoded.split("/").filter(Boolean);
  if (segments.length === 0 || segments.some((seg) => seg.startsWith(".") || seg === "..")) {
    return null;
  }
  const resolved = path.resolve(publicDir, ...segments);
  if (!resolved.startsWith(publicDir + path.sep)) {
    return null;
  }
  try {
    const stat = fs.statSync(resolved);
    return stat.isFile() ? { filePath: resolved, stat } : null;
  } catch {
    return null;
  }
}

function createStaticAssetResponse(request, filePath, stat) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = STATIC_MIME_TYPES[ext] || "application/octet-stream";
  const headers = new Headers({
    "content-type": contentType,
    "accept-ranges": "bytes",
    "x-content-type-options": "nosniff",
  });

  const rangeHeader = request.headers.get("range");
  if (rangeHeader && stat.size > 0) {
    const match = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i);
    if (match && (match[1] || match[2])) {
      const start = match[1]
        ? Number.parseInt(match[1], 10)
        : Math.max(0, stat.size - Number.parseInt(match[2], 10));
      const end =
        match[1] && match[2]
          ? Math.min(Number.parseInt(match[2], 10), stat.size - 1)
          : stat.size - 1;
      if (
        Number.isNaN(start) ||
        Number.isNaN(end) ||
        start < 0 ||
        start >= stat.size ||
        start > end
      ) {
        headers.set("content-range", `bytes */${stat.size}`);
        return new Response(null, { status: 416, headers });
      }
      const length = end - start + 1;
      headers.set("content-range", `bytes ${start}-${end}/${stat.size}`);
      headers.set("content-length", String(length));
      if (request.method === "HEAD") {
        return new Response(null, { status: 206, headers });
      }
      const stream = Readable.toWeb(fs.createReadStream(filePath, { start, end }));
      return new Response(stream, { status: 206, headers });
    }
  }

  headers.set("content-length", String(stat.size));
  if (request.method === "HEAD") {
    return new Response(null, { status: 200, headers });
  }
  const stream = Readable.toWeb(fs.createReadStream(filePath));
  return new Response(stream, { status: 200, headers });
}

function buildWebRequest(req, listenPort) {
  const hostHeader = req.headers.host || `127.0.0.1:${listenPort}`;
  const protoHeader = req.headers["x-forwarded-proto"];
  const proto =
    typeof protoHeader === "string" && protoHeader.split(",")[0].trim() === "https"
      ? "https"
      : "http";
  const url = new URL(req.url || "/", `${proto}://${hostHeader}`);

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined || HOP_BY_HOP_HEADERS.has(key.toLowerCase())) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const init = {
    method: req.method || "GET",
    headers,
    ...(hasBody ? { body: Readable.toWeb(req), duplex: "half" } : {}),
  };
  return new Request(url.toString(), init);
}

async function writeWebResponse(res, webResponse, method) {
  res.statusCode = webResponse.status;
  const setCookies =
    typeof webResponse.headers.getSetCookie === "function"
      ? webResponse.headers.getSetCookie()
      : [];
  webResponse.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === "set-cookie" || HOP_BY_HOP_HEADERS.has(lower)) return;
    res.setHeader(key, value);
  });
  if (setCookies.length > 0) {
    res.setHeader("set-cookie", setCookies);
  }

  if (method === "HEAD" || !webResponse.body) {
    await webResponse.body?.cancel?.().catch(() => {});
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(webResponse.body);
  nodeStream.on("error", () => {
    if (!res.writableEnded) res.destroy();
  });
  nodeStream.pipe(res);
}

function startWorkerHttpServer(worker, outputDir, host, listenPort) {
  const publicDir = path.resolve(outputDir, "public");
  const sourcePublicDir = path.resolve(outputDir, "..", "public");
  const assetsBinding = {
    async fetch(request) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }
      const pathname = new URL(request.url).pathname;
      const hit = resolveSafeStaticFile(publicDir, pathname);
      if (!hit) return new Response("Not Found", { status: 404 });
      return createStaticAssetResponse(request, hit.filePath, hit.stat);
    },
  };

  const env = { ...process.env, ASSETS: assetsBinding };
  const ctx = {
    waitUntil(promise) {
      Promise.resolve(promise).catch(() => {});
    },
    passThroughOnException() {},
  };

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const webRequest = buildWebRequest(req, listenPort);
        const pathname = new URL(webRequest.url).pathname;
        // For local Node runs without an external fallback URL, serve existing local demo videos directly.
        if (
          (webRequest.method === "GET" || webRequest.method === "HEAD") &&
          !process.env.DEMO_VIDEOS_PUBLIC_BASE_URL &&
          /^\/demo-videos\/[^/]+\.(?:mp4|webm)$/i.test(pathname)
        ) {
          const hit =
            resolveSafeStaticFile(publicDir, pathname) ??
            resolveSafeStaticFile(sourcePublicDir, pathname);
          if (hit) {
            await writeWebResponse(
              res,
              createStaticAssetResponse(webRequest, hit.filePath, hit.stat),
              webRequest.method,
            );
            return;
          }
        }
        const webResponse = await worker.fetch(webRequest, env, ctx);
        await writeWebResponse(res, webResponse, webRequest.method);
      } catch (error) {
        console.error("[server] Request failed:", error);
        if (!res.headersSent) {
          res.statusCode = 500;
          res.setHeader("content-type", "text/plain; charset=utf-8");
          res.end("Internal Server Error");
        } else if (!res.writableEnded) {
          res.end();
        }
      }
    });

    server.once("error", reject);
    server.listen(Number(listenPort), host, () => {
      resolve(server);
    });
  });
}

export async function startProductionServer() {
  const { port: cliPort, host: cliHost } = parseStartArgs();
  const host = cliHost || process.env.NITRO_HOST || "0.0.0.0";

  let portInUse;
  if (
    !cliPort &&
    !process.env.NITRO_PORT &&
    process.env.PORT &&
    VALID_PORT_RE.test(process.env.PORT)
  ) {
    portInUse = await isPortOccupied(process.env.PORT, host);
  }

  const listenPort = resolveListenPort(process.env, { cliPort, portInUse });

  process.env.NODE_ENV = process.env.NODE_ENV || "production";
  process.env.NITRO_PORT = listenPort;
  process.env.NITRO_HOST = host;

  let started = false;

  process.on("unhandledRejection", (reason) => {
    console.error("[server] Unhandled promise rejection:", reason);
    if (!started) process.exit(1);
  });

  process.on("uncaughtException", (error) => {
    console.error("[server] Uncaught exception:", error);
    const code = error && typeof error === "object" ? error.code : undefined;
    if (!started || code === "EADDRINUSE" || code === "EACCES") {
      process.exit(1);
    }
  });

  const outputDir = resolveOutputDir();
  const serverEntry = resolveServerEntryPath();
  if (!fs.existsSync(serverEntry)) {
    console.error(
      `[server] Missing production build output at ${serverEntry}. Run "npm run build" first.`,
    );
    process.exit(1);
  }

  const mod = await import(pathToFileURL(serverEntry).href);
  const preset = readNitroPreset(outputDir);
  const worker =
    mod?.default && typeof mod.default.fetch === "function"
      ? mod.default
      : typeof mod?.fetch === "function"
        ? mod
        : null;

  if (worker && preset.startsWith("cloudflare")) {
    await startWorkerHttpServer(worker, outputDir, host, listenPort);
  }
  started = true;
}

const isDirectEntry =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  await startProductionServer();
}
