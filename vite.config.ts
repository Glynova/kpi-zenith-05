import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, type Plugin } from "vite";

import { classifyDemoVideoPath } from "./src/lib/demo-video-r2";

const nitroPreset =
  process.env.NITRO_PRESET === "node-server" ? "node-server" : "cloudflare-module";

function demoVideoSecurityGuard(): Plugin {
  return {
    name: "daraven-demo-video-security-guard",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url ?? "";
        const pathname = rawUrl.split("?")[0] ?? "";
        if (pathname.startsWith("/demo-videos/")) {
          const classification = classifyDemoVideoPath(pathname);
          if (classification.kind === "blocked") {
            res.statusCode = 403;
            res.setHeader("content-type", "text/plain; charset=utf-8");
            res.setHeader("cache-control", "no-store");
            res.setHeader("x-content-type-options", "nosniff");
            res.end("Forbidden");
            return;
          }
        }
        next();
      });
    },
  };
}

export default defineConfig(({ command }) => ({
  resolve: {
    tsconfigPaths: true,
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
  },
  plugins: [
    demoVideoSecurityGuard(),
    tailwindcss(),
    tanstackStart(),
    ...(command === "build"
      ? [
          nitro(
            nitroPreset === "cloudflare-module"
              ? {
                  preset: "cloudflare-module",
                  cloudflare: {
                    deployConfig: true,
                    nodeCompat: true,
                  },
                }
              : { preset: nitroPreset },
          ),
        ]
      : []),
    viteReact(),
  ],
}));
