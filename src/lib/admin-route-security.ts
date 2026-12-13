export const ADMIN_RESPONSE_HEADERS: Record<string, string> = {
  "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet",
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  "Referrer-Policy": "same-origin",
};

export const ADMIN_ROBOTS_META = [
  { name: "robots", content: "noindex, nofollow, noarchive, nosnippet" },
  { name: "googlebot", content: "noindex, nofollow, noarchive, nosnippet" },
] as const;

export function isAdminRoutePathname(pathname: string): boolean {
  const normalized = pathname.trim();
  return normalized === "/admin" || normalized.startsWith("/admin/");
}

export function applyAdminSecurityHeaders(response: Response, pathname: string): Response {
  if (!isAdminRoutePathname(pathname)) {
    return response;
  }

  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(ADMIN_RESPONSE_HEADERS)) {
    headers.set(key, value);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
