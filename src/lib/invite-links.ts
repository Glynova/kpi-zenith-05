export const APP_URL = import.meta.env.VITE_PUBLIC_APP_URL || "https://daraven.com";
export const PENDING_INVITE_KEY = "daraven_pending_invite";

export function isInviteToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

export function buildInviteUrl(token: string, appUrl = APP_URL): string {
  if (!isInviteToken(token)) throw new Error("This invitation link is not valid");
  return `${appUrl.replace(/\/$/, "")}/invite/${token}`;
}

const DARAVEN_PRODUCTION_URL = "https://daraven.com";

export function isDaravenHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return host === "daraven.com" || host.endsWith(".daraven.com");
}

export function resolveDaravenAdminOrigin(candidate?: string | null): string {
  if (!candidate || typeof candidate !== "string") return DARAVEN_PRODUCTION_URL;
  const trimmed = candidate.trim();
  if (!trimmed) return DARAVEN_PRODUCTION_URL;
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      !isDaravenHostname(parsed.hostname)
    ) {
      return DARAVEN_PRODUCTION_URL;
    }
    return parsed.origin;
  } catch {
    return DARAVEN_PRODUCTION_URL;
  }
}

export function buildAdminInviteUrl(token: string, appUrl = APP_URL): string {
  if (!isInviteToken(token)) throw new Error("This invitation link is not valid");
  return `${resolveDaravenAdminOrigin(appUrl)}/admin/login?invite=${token}`;
}

export function buildAdminLoginUrl(appUrl = APP_URL): string {
  return `${resolveDaravenAdminOrigin(appUrl)}/admin/login`;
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
