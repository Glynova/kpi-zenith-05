import handler from "@tanstack/react-start/server-entry";

function jsonHealthResponse(): Response {
  return new Response(JSON.stringify({ ok: true, status: "healthy" }), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export default {
  async fetch(request: Request, env?: unknown, ctx?: unknown): Promise<Response> {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/health" || pathname === "/healthz" || pathname === "/api/health") {
      return jsonHealthResponse();
    }
    return handler.fetch(request, env as never, ctx as never);
  },
};
