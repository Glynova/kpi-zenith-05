import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";

const errorMiddleware = createMiddleware().server(async ({ next, request }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    let isJsonTarget = false;
    try {
      const pathname = new URL(request.url).pathname;
      const accept = request.headers.get("accept") ?? "";
      isJsonTarget =
        pathname.startsWith("/_serverFn") ||
        pathname.startsWith("/api/") ||
        (accept.includes("application/json") && !accept.includes("text/html"));
    } catch {
      // ignore URL parse error
    }
    if (isJsonTarget) {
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
});

// Start installs this automatically when src/start.ts is absent; defining the
// file opts out, so re-add it explicitly to keep server functions protected
// from cross-site requests.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth],
  requestMiddleware: [errorMiddleware, csrfMiddleware],
}));
