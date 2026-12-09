import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const VALID_PORT_RE = /^\d+$/;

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

function resolveServerEntryPath() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRootCandidate = path.resolve(scriptDir, "..", ".output/server/index.mjs");
  if (fs.existsSync(repoRootCandidate)) {
    return repoRootCandidate;
  }
  return path.resolve(process.cwd(), ".output/server/index.mjs");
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

  const serverEntry = resolveServerEntryPath();
  if (!fs.existsSync(serverEntry)) {
    console.error(
      `[server] Missing production build output at ${serverEntry}. Run "npm run build" first.`,
    );
    process.exit(1);
  }

  await import(pathToFileURL(serverEntry).href);
  started = true;
}

const isDirectEntry =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  await startProductionServer();
}
