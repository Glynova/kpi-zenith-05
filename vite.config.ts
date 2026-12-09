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

export default defineConfig({
  plugins: [suppressUseClientDirectiveWarnings, nitroPreviewBridge],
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
