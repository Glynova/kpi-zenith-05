import { describe, expect, it } from "vitest";
import {
  APP_URL,
  buildAdminInviteUrl,
  buildAdminLoginUrl,
  buildInviteAuthRedirectUrl,
  buildInviteUrl,
  invitationError,
  isInviteToken,
  resolveDaravenAdminOrigin,
} from "./invite-links";

const token = "a".repeat(64);
describe("production invitation URLs", () => {
  it("uses the single production APP_URL for invite links", () => {
    expect(APP_URL).toBe(import.meta.env.VITE_PUBLIC_APP_URL || "https://daraven.com");
    expect(buildInviteUrl(token)).toBe(`${APP_URL}/invite/${token}`);
  });
  it("uses an explicit server APP_URL without adding a duplicate slash", () => {
    expect(buildInviteUrl(token, "https://daraven.com/")).toBe(
      `https://daraven.com/invite/${token}`,
    );
  });
  it("uses APP_URL for signup confirmation and OAuth callback redirects", () => {
    expect(buildInviteAuthRedirectUrl(token)).toBe(`${APP_URL}/auth/callback?invite=${token}`);
  });
  it("rejects malformed tokens for every invitation URL", () => {
    expect(isInviteToken("//attacker.example")).toBe(false);
    expect(() => buildInviteUrl("invalid")).toThrow("not valid");
    expect(() => buildInviteAuthRedirectUrl("invalid")).toThrow("not valid");
    expect(() => buildAdminInviteUrl("invalid")).toThrow("not valid");
  });
});

describe("Daraven-only Admin Team invitation and login URLs", () => {
  it("allows daraven.com and subdomains while building direct /admin/login URLs", () => {
    expect(buildAdminInviteUrl(token, "https://daraven.com/admin/team")).toBe(
      `https://daraven.com/admin/login?invite=${token}`,
    );
    expect(buildAdminInviteUrl(token, "https://app.daraven.com")).toBe(
      `https://app.daraven.com/admin/login?invite=${token}`,
    );
    expect(buildAdminLoginUrl("https://daraven.com")).toBe("https://daraven.com/admin/login");
  });

  it("ignores Lovable, AI Studio preview, localhost, and untrusted origins", () => {
    const nonProductionOrigins = [
      "https://id-preview--c5cdce3b-6d7c-40eb-9e3a-30c3cb8fa501.lovable.app",
      "https://sandbox.lovableproject.com",
      "https://ais-dev-b7mvzxtudi5dzzyypvib4k-262704072505.asia-east1.run.app",
      "http://localhost:3000",
      "https://evil.example",
      "https://evil-daraven.com",
      "https://daraven.com.evil.com",
      "http://daraven.com",
      "https://user:pass@daraven.com",
      "javascript:alert(1)",
    ];
    for (const candidate of nonProductionOrigins) {
      expect(resolveDaravenAdminOrigin(candidate)).toBe("https://daraven.com");
      expect(buildAdminInviteUrl(token, candidate)).toBe(
        `https://daraven.com/admin/login?invite=${token}`,
      );
      expect(buildAdminLoginUrl(candidate)).toBe("https://daraven.com/admin/login");
    }
  });
});
describe("invitation acceptance states", () => {
  it("rejects invalid invitations", () =>
    expect(invitationError(null)).toBe("This invitation link is not valid."));
  it("rejects expired invitations", () =>
    expect(invitationError({ status: "pending", expired: true })).toBe(
      "This invitation has expired. Ask the workspace owner for a new link.",
    ));
  it("rejects revoked invitations", () =>
    expect(invitationError({ status: "revoked", expired: false })).toBe(
      "This invitation was cancelled.",
    ));
  it("rejects used invitations", () =>
    expect(invitationError({ status: "accepted", expired: false })).toBe(
      "This invitation was already used.",
    ));
  it("allows valid pending invitations", () =>
    expect(invitationError({ status: "pending", expired: false })).toBeNull());
});
