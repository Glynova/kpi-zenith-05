import "./lib/error-capture";
import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";
import { handleDemoVideoRequest } from "./lib/demo-video-r2";
import { consumeLastCapturedError, describeError, isRequestAbortError } from "./lib/error-capture";

const HEALTH_PATHS = new Set(["/health", "/healthz", "/api/health"]);

const startHandler = createStartHandler(defaultStreamHandler);

function createHealthResponse(method: string): Response {
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  };
  if (method === "HEAD") {
    return new Response(null, { status: 200, headers });
  }
  return new Response(JSON.stringify({ ok: true, status: "healthy" }), {
    status: 200,
    headers,
  });
}

export default {
  async fetch(request: Request, env?: unknown, _ctx?: unknown): Promise<Response> {
    let pathname = "";
    try {
      pathname = new URL(request.url).pathname;
    } catch {
      return new Response("Bad Request", { status: 400 });
    }

    if (HEALTH_PATHS.has(pathname) && (request.method === "GET" || request.method === "HEAD")) {
      return createHealthResponse(request.method);
    }

    try {
      const demoVideoResponse = await handleDemoVideoRequest(request, env);
      if (demoVideoResponse) {
        return demoVideoResponse;
      }

      return await startHandler(request);
    } catch (error) {
      if (isRequestAbortError(error) || request.signal?.aborted) {
        return new Response(null, { status: 499 });
      }

      const rootError = consumeLastCapturedError() ?? error;
      if (isRequestAbortError(rootError)) {
        return new Response(null, { status: 499 });
      }

      console.error("[server] Request failed:", describeError(rootError));
      return new Response("Internal Server Error", {
        status: 500,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
  },
};
