// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import type { Plugin } from "vite";

if (
  process.argv.includes("build") &&
  !process.argv.includes("development") &&
  !process.argv.includes("--mode=development")
) {
  process.env.NODE_ENV = "production";
}

const suppressUseClientDirectiveWarnings: Plugin = {
  name: "suppress-use-client-directive-warnings",
  enforce: "post",
  configEnvironment(_name, config) {
    config.build ??= {};
    config.build.rolldownOptions ??= {};
    const prevOnLog = config.build.rolldownOptions.onLog;
    config.build.rolldownOptions.onLog = (level, log, defaultHandler) => {
      if (
        log.code === "MODULE_LEVEL_DIRECTIVE" &&
        typeof log.message === "string" &&
        log.message.includes('"use client"')
      ) {
        return;
      }
      if (prevOnLog) {
        prevOnLog(level, log, defaultHandler);
      } else {
        defaultHandler(level, log);
      }
    };
  },
};

const nitroPreviewBridge: Plugin = {
  name: "daraven:nitro-preview",
  apply: (_config, env) => Boolean(env.isPreview),
  async configurePreviewServer(server) {
    const { nitro } = await import("nitro/vite");
    const plugins = nitro({ preset: "node-server" }) as Plugin[];
    const previewPlugin = plugins.find((p) => p?.name === "nitro:preview");
    const hook = previewPlugin?.configurePreviewServer;
    if (typeof hook === "function") {
      await hook.call(this, server);
    } else if (hook && typeof hook === "object" && typeof hook.handler === "function") {
      await hook.handler.call(this, server);
    }
  },
};

const WARM_SHELL_ROUTES = [
  "/",
  "/pricing",
  "/auth",
  "/auth/staff",
  "/cashier-home",
  "/dashboard",
  "/pos",
  "/stock",
  "/stock/add",
  "/stock/bulk",
  "/stock/barcodes",
  "/stock/count",
  "/money",
  "/more",
  "/customers",
  "/sales",
  "/expenses",
  "/invoices",
  "/tables",
  "/time-clock",
  "/attendance",
  "/employees",
  "/suppliers",
  "/purchase-orders",
  "/reports",
  "/daily-close",
  "/offline-queue",
  "/settings",
];

const STATIC_PUBLIC_PWA_ASSETS = [
  "/site.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/favicon-32x32.png",
  "/favicon-16x16.png",
  "/favicon.png",
  "/favicon.ico",
  "/og-share.jpg",
  "/pwa-mobile.jpg",
];

const pwaAssetManifestPlugin: Plugin = {
  name: "daraven:pwa-asset-manifest",
  configureServer(server) {
    server.middlewares.use("/pwa-assets.json", (_req, res) => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(
        JSON.stringify({
          version: "dev",
          generatedAt: new Date().toISOString(),
          assets: [...STATIC_PUBLIC_PWA_ASSETS, "/src/styles.css"],
          routes: WARM_SHELL_ROUTES,
        }),
      );
    });
  },
  generateBundle(_options, bundle) {
    if (this.environment?.name !== "client") return;
    const assets = new Set<string>(STATIC_PUBLIC_PWA_ASSETS);
    for (const [fileName, output] of Object.entries(bundle)) {
      if (!fileName || fileName.endsWith(".map")) continue;
      if (
        (output.type === "chunk" || output.type === "asset") &&
        /\.(?:js|mjs|cjs|css|woff2?|png|jpe?g|webp|svg|ico)$/i.test(fileName)
      ) {
        assets.add(fileName.startsWith("/") ? fileName : `/${fileName}`);
      }
    }
    this.emitFile({
      type: "asset",
      fileName: "pwa-assets.json",
      source: JSON.stringify(
        {
          version: `build-${Date.now()}`,
          generatedAt: new Date().toISOString(),
          assets: Array.from(assets).sort(),
          routes: WARM_SHELL_ROUTES,
        },
        null,
        2,
      ),
    });
  },
};

export default defineConfig({
  plugins: [suppressUseClientDirectiveWarnings, nitroPreviewBridge, pwaAssetManifestPlugin],
  vite: {
    server: {
      host: "0.0.0.0",
      port: 3000,
      allowedHosts: true,
    },
  },
  nitro: {
    preset: "node-server",
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    router: {
      codeSplittingOptions: {
        defaultBehavior: [],
      },
    },
  },
});
