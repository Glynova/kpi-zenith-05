import "./lib/error-capture";

import { applyAdminSecurityHeaders } from "./lib/admin-route-security";
import { handleDemoVideoRequest } from "./lib/demo-video-r2";
import { consumeLastCapturedError, isRequestAbortError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

function wantsJsonError(request: Request): boolean {
  try {
    const pathname = new URL(request.url).pathname;
    if (pathname.startsWith("/_serverFn") || pathname.startsWith("/api/")) {
      return true;
    }
  } catch {
    // ignore malformed URL
  }
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("application/json") && !accept.includes("text/html");
}

function buildCatastrophicErrorResponse(request: Request): Response {
  if (wantsJsonError(request)) {
    return Response.json(
      { error: "Internal server error" },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(
  request: Request,
  response: Response,
): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  if (request.signal?.aborted) {
    return new Response(null, { status: 499, headers: { "cache-control": "no-store" } });
  }
  const captured = consumeLastCapturedError();
  if (captured && isRequestAbortError(captured)) {
    return new Response(null, { status: 499, headers: { "cache-control": "no-store" } });
  }
  console.error(captured ?? new Error(`h3 swallowed SSR error: ${body}`));
  return buildCatastrophicErrorResponse(request);
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    let pathname = "";
    try {
      const url = new URL(request.url);
      pathname = url.pathname;
      if (
        (request.method === "GET" || request.method === "HEAD") &&
        (url.pathname === "/health" ||
          url.pathname === "/healthz" ||
          url.pathname === "/api/health")
      ) {
        return Response.json(
          { ok: true, status: "healthy" },
          { status: 200, headers: { "cache-control": "no-store" } },
        );
      }
      if (request.signal?.aborted) {
        return new Response(null, { status: 499, headers: { "cache-control": "no-store" } });
      }
      const demoVideoResponse = await handleDemoVideoRequest(request, env);
      if (demoVideoResponse) {
        return demoVideoResponse;
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(request, response);
      return applyAdminSecurityHeaders(normalized, pathname);
    } catch (error) {
      if (request.signal?.aborted || isRequestAbortError(error)) {
        return new Response(null, { status: 499, headers: { "cache-control": "no-store" } });
      }
      console.error(error);
      return applyAdminSecurityHeaders(buildCatastrophicErrorResponse(request), pathname);
    }
  },
};
