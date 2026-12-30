import serverEntry from "@tanstack/react-start/server-entry";

import { handleDemoVideoRequest } from "@/lib/demo-video-r2";

const HEALTH_PATHS = new Set(["/health", "/healthz", "/api/health"]);
const CALLBACK_ALIAS_PATHS = new Set(["/auth/callback/", "/callback", "/callback/"]);

export default {
  async fetch(request: Request, env?: unknown, ctx?: unknown): Promise<Response> {
    const reqUrl = new URL(request.url);
    const pathname = reqUrl.pathname;
    if (HEALTH_PATHS.has(pathname)) {
      return new Response(JSON.stringify({ ok: true, status: "healthy" }), {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }

    if (CALLBACK_ALIAS_PATHS.has(pathname)) {
      return new Response(null, {
        status: 302,
        headers: {
          location: `/auth/callback${reqUrl.search}`,
          "cache-control": "no-store",
        },
      });
    }

    const demoVideoResponse = await handleDemoVideoRequest(request, env);
    if (demoVideoResponse) {
      return demoVideoResponse;
    }

    return (
      serverEntry.fetch as (
        req: Request,
        env?: unknown,
        ctx?: unknown,
      ) => Promise<Response> | Response
    )(request, env, ctx);
  },
};
