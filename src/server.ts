import "@/lib/error-capture";
import handler from "@tanstack/react-start/server-entry";
import { applyAdminSecurityHeaders } from "@/lib/admin-route-security";
import { handleDemoVideoRequest } from "@/lib/demo-video-r2";
import { consumeLastCapturedError, describeError, isRequestAbortError } from "@/lib/error-capture";

const HEALTH_PATHS = new Set(["/health", "/healthz", "/api/health"]);

export default {
  async fetch(request: Request, env?: unknown, ctx?: unknown): Promise<Response> {
    let pathname = "/";
    try {
      pathname = new URL(request.url).pathname;
    } catch {
      // Ignore invalid URL parse and let downstream handler respond cleanly
    }

    if ((request.method === "GET" || request.method === "HEAD") && HEALTH_PATHS.has(pathname)) {
      return Response.json(
        { ok: true, status: "healthy" },
        {
          status: 200,
          headers: { "cache-control": "no-store" },
        },
      );
    }

    const demoVideoResponse = await handleDemoVideoRequest(request, env);
    if (demoVideoResponse) {
      return demoVideoResponse;
    }

    if (request.signal?.aborted) {
      return new Response(null, { status: 499 });
    }

    try {
      const startFetch = handler.fetch as (req: Request, ...args: unknown[]) => Promise<Response>;
      const response = await startFetch(request, env, ctx);

      if (response.status >= 500) {
        if (request.signal?.aborted) {
          return new Response(null, { status: 499 });
        }
        const captured = consumeLastCapturedError();
        if (captured && !isRequestAbortError(captured)) {
          console.error(`[server] 500 on ${request.method} ${pathname}:`, describeError(captured));
        }
      }

      return applyAdminSecurityHeaders(response, pathname);
    } catch (error) {
      if (isRequestAbortError(error) || request.signal?.aborted) {
        return new Response(null, { status: 499 });
      }
      const captured = consumeLastCapturedError();
      const rootError = captured ?? error;
      if (isRequestAbortError(rootError)) {
        return new Response(null, { status: 499 });
      }
      console.error(
        `[server] Unhandled error on ${request.method} ${pathname}:`,
        describeError(rootError),
      );
      throw error;
    }
  },
};
