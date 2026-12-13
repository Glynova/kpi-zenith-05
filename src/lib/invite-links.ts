export const APP_URL = import.meta.env.VITE_PUBLIC_APP_URL || "https://daraven.com";
export const PENDING_INVITE_KEY = "daraven_pending_invite";

export function isInviteToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

export function buildInviteUrl(token: string, appUrl = APP_URL): string {
  if (!isInviteToken(token)) throw new Error("This invitation link is not valid");
  return `${appUrl.replace(/\/$/, "")}/invite/${token}`;
}

const CANONICAL_PRODUCTION_URL = "https://daraven.com";

export function isTrustedAdminInviteHost(
  hostname: string,
  extraAllowedHost?: string | null,
): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  if (host === "localhost" || host === "127.0.0.1") return true;
  if (host === "daraven.com" || host.endsWith(".daraven.com")) return true;
  if (host.endsWith(".lovable.app") || host.endsWith(".lovableproject.com")) return true;
  if (host.endsWith(".run.app")) return true;
  if (extraAllowedHost && host === extraAllowedHost.trim().toLowerCase()) return true;
  return false;
}

export function isTrustedAdminInviteOrigin(
  candidate?: string | null,
  extraAllowedOrigin?: string | null,
): string | null {
  if (!candidate || typeof candidate !== "string") return null;
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password || !parsed.hostname) return null;
    const host = parsed.hostname.toLowerCase();
    const isLocal = host === "localhost" || host === "127.0.0.1";
    if (isLocal) {
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    } else if (parsed.protocol !== "https:") {
      return null;
    }

    let extraHost: string | null = null;
    if (extraAllowedOrigin) {
      try {
        extraHost = new URL(extraAllowedOrigin).hostname.toLowerCase();
      } catch {
        extraHost = null;
      }
    }
    if (!isTrustedAdminInviteHost(host, extraHost)) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function resolveAdminInviteOrigin(
  candidates: Array<string | null | undefined>,
  fallbackAppUrl = APP_URL,
): string {
  const safeFallback =
    isTrustedAdminInviteOrigin(fallbackAppUrl, fallbackAppUrl) ?? CANONICAL_PRODUCTION_URL;
  for (const candidate of candidates) {
    const trusted = isTrustedAdminInviteOrigin(candidate, safeFallback);
    if (trusted) return trusted;
  }
  return safeFallback;
}

export function isPreviewAdminInviteUrl(urlString: string): boolean {
  try {
    const host = new URL(urlString).hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host.endsWith(".lovable.app") ||
      host.endsWith(".lovableproject.com") ||
      host.endsWith(".run.app")
    );
  } catch {
    return false;
  }
}

export function buildAdminInviteUrl(token: string, appUrl = APP_URL): string {
  if (!isInviteToken(token)) throw new Error("This invitation link is not valid");
  const resolvedOrigin = resolveAdminInviteOrigin([appUrl], APP_URL);
  return `${resolvedOrigin}/admin/invite/${token}`;
}

export function buildInviteAuthRedirectUrl(token: string): string {
  if (!isInviteToken(token)) throw new Error("This invitation link is not valid");
  return `${APP_URL}/auth/callback?invite=${encodeURIComponent(token)}`;
}

export type InvitationState = { status: string; expired: boolean };
export function invitationError(invite: InvitationState | null): string | null {
  if (!invite) return "This invitation link is not valid.";
  if (invite.status === "accepted") return "This invitation was already used.";
  if (invite.status !== "pending") return "This invitation was cancelled.";
  if (invite.expired) return "This invitation has expired. Ask the workspace owner for a new link.";
  return null;
}
