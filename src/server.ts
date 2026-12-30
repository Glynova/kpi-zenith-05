import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";
import type { Register } from "@tanstack/react-router";
import type { RequestHandler } from "@tanstack/react-start/server";

import { handleDemoVideoRequest } from "@/lib/demo-video-r2";

const ssrFetch = createStartHandler(defaultStreamHandler);

export type ServerEntry = { fetch: RequestHandler<Register> };

export function createServerEntry(entry: ServerEntry): ServerEntry {
  return {
    async fetch(...args) {
      return await entry.fetch(...args);
    },
  };
}

export default createServerEntry({
  async fetch(request, opts) {
    const url = new URL(request.url);
    if (url.pathname === "/~oauth" || url.pathname.startsWith("/~oauth/")) {
      return Response.redirect(new URL("/auth", url.origin), 302);
    }
    const cfEnv = (globalThis as { __env__?: unknown }).__env__;
    const videoResponse = await handleDemoVideoRequest(request, cfEnv);
    if (videoResponse) {
      return videoResponse;
    }
    return await ssrFetch(request, opts);
  },
});
