import "./lib/error-capture";
import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";
import type { Register } from "@tanstack/react-router";
import type { RequestHandler } from "@tanstack/react-start/server";
import { applyAdminSecurityHeaders } from "./lib/admin-route-security";
import { handleDemoVideoRequest } from "./lib/demo-video-r2";
import { isRequestAbortError } from "./lib/error-capture";

const startFetch = createStartHandler(defaultStreamHandler);

export type ServerEntry = { fetch: RequestHandler<Register> };

function getPathname(request: Request): string {
  try {
    return new URL(request.url).pathname;
  } catch {
    return "";
  }
}

export function createServerEntry(entry: ServerEntry): ServerEntry {
  return {
    async fetch(request, opts) {
      const pathname = getPathname(request);
      try {
        if (pathname.startsWith("/demo-videos/")) {
          const demoVideoResponse = await handleDemoVideoRequest(request);
          if (demoVideoResponse) {
            return demoVideoResponse;
          }
        }
        const response = await entry.fetch(request, opts);
        return applyAdminSecurityHeaders(response, pathname);
      } catch (error) {
        if (request.signal?.aborted || isRequestAbortError(error)) {
          return applyAdminSecurityHeaders(
            new Response(null, { status: 499, statusText: "Client Closed Request" }),
            pathname,
          );
        }
        throw error;
      }
    },
  };
}

export default createServerEntry({ fetch: startFetch });
