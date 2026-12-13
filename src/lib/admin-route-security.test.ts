import { describe, expect, it } from "vitest";

import {
  ADMIN_RESPONSE_HEADERS,
  ADMIN_ROBOTS_META,
  applyAdminSecurityHeaders,
  isAdminRoutePathname,
} from "./admin-route-security";
import { buildUnprivilegedAdminSession } from "./platform-auth.functions";

describe("admin route security & masking helpers", () => {
  it("matches exact /admin and nested /admin/* paths without false-matching unrelated paths", () => {
    expect(isAdminRoutePathname("/admin")).toBe(true);
    expect(isAdminRoutePathname("/admin/")).toBe(true);
    expect(isAdminRoutePathname("/admin/login")).toBe(true);
    expect(isAdminRoutePathname("/admin/team")).toBe(true);
    expect(isAdminRoutePathname("/admin/invite/abc123")).toBe(true);

    expect(isAdminRoutePathname("/")).toBe(false);
    expect(isAdminRoutePathname("/dashboard")).toBe(false);
    expect(isAdminRoutePathname("/more")).toBe(false);
    expect(isAdminRoutePathname("/administrator")).toBe(false);
    expect(isAdminRoutePathname("/admin-help")).toBe(false);
  });

  it("injects noindex, no-store cache control, and referrer headers on admin responses only", () => {
    const adminResp = new Response("<html></html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    });
    const secured = applyAdminSecurityHeaders(adminResp, "/admin/login");
    expect(secured.headers.get("X-Robots-Tag")).toBe(ADMIN_RESPONSE_HEADERS["X-Robots-Tag"]);
    expect(secured.headers.get("Cache-Control")).toBe(ADMIN_RESPONSE_HEADERS["Cache-Control"]);
    expect(secured.headers.get("Pragma")).toBe("no-cache");
    expect(secured.headers.get("Referrer-Policy")).toBe("same-origin");
    expect(secured.headers.get("content-type")).toBe("text/html");

    const publicResp = new Response("<html></html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    });
    const untouched = applyAdminSecurityHeaders(publicResp, "/pricing");
    expect(untouched.headers.get("X-Robots-Tag")).toBeNull();
    expect(untouched.headers.get("Cache-Control")).toBeNull();
  });

  it("provides strict noindex robots meta directives for route heads", () => {
    expect(ADMIN_ROBOTS_META).toEqual([
      { name: "robots", content: "noindex, nofollow, noarchive, nosnippet" },
      { name: "googlebot", content: "noindex, nofollow, noarchive, nosnippet" },
    ]);
  });

  it("never discloses admin configuration or bootstrap metadata to non-admin callers", () => {
    const payload = buildUnprivilegedAdminSession("user-123");
    expect(payload).toEqual({
      isPlatformAdmin: false,
      role: null,
      capabilities: null,
      email: null,
      userId: "user-123",
      needsBootstrap: false,
      adminConfigured: false,
    });
  });
});
