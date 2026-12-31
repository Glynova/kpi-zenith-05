import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";

import { handleDemoVideoRequest } from "@/lib/demo-video-r2";
import { isRequestAbortError } from "@/lib/error-capture";

const startHandler = createStartHandler(defaultStreamHandler);

const HEALTH_PATHS = new Set(["/health", "/healthz", "/api/health"]);

export default {
  async fetch(request: Request, env?: unknown, ctx?: unknown): Promise<Response> {
    let pathname = "/";
    try {
      pathname = new URL(request.url).pathname;
    } catch {
      pathname = "/";
    }

    if (HEALTH_PATHS.has(pathname)) {
      return new Response(JSON.stringify({ ok: true, status: "healthy" }), {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }

    try {
      const demoVideoResponse = await handleDemoVideoRequest(request, env);
      if (demoVideoResponse) {
        return demoVideoResponse;
      }

      return await (
        startHandler as unknown as (req: Request, e?: unknown, c?: unknown) => Promise<Response>
      )(request, env, ctx);
    } catch (error) {
      if (isRequestAbortError(error) || request.signal?.aborted) {
        return new Response(null, { status: 499 });
      }
      throw error;
    }
  },
};
