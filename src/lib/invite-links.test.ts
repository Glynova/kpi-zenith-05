import { describe, expect, it } from "vitest";
import {
  APP_URL,
  buildAdminInviteUrl,
  buildInviteAuthRedirectUrl,
  buildInviteUrl,
  invitationError,
  isInviteToken,
  isPreviewAdminInviteUrl,
  resolveAdminInviteOrigin,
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

describe("preview-aware Admin Team invitation URLs", () => {
  it("accepts Daraven, Lovable, AI Studio Cloud Run, and localhost origins", () => {
    const lovable = "https://id-preview--c5cdce3b-6d7c-40eb-9e3a-30c3cb8fa501.lovable.app";
    const aistudio = "https://ais-dev-b7mvzxtudi5dzzyypvib4k-262704072505.asia-east1.run.app";
    expect(buildAdminInviteUrl(token, `${lovable}/admin/team?foo=1`)).toBe(
      `${lovable}/admin/invite/${token}`,
    );
    expect(buildAdminInviteUrl(token, aistudio)).toBe(`${aistudio}/admin/invite/${token}`);
    expect(buildAdminInviteUrl(token, "https://app.daraven.com")).toBe(
      `https://app.daraven.com/admin/invite/${token}`,
    );
    expect(buildAdminInviteUrl(token, "http://localhost:3000")).toBe(
      `http://localhost:3000/admin/invite/${token}`,
    );
    expect(isPreviewAdminInviteUrl(`${lovable}/admin/invite/${token}`)).toBe(true);
    expect(isPreviewAdminInviteUrl(`https://daraven.com/admin/invite/${token}`)).toBe(false);
  });

  it("rejects untrusted, insecure external http, credentialed, or suffix-spoofed origins", () => {
    const untrusted = [
      "https://evil.example",
      "https://evil-daraven.com",
      "https://daraven.com.evil.com",
      "http://id-preview--abc.lovable.app",
      "https://user:pass@daraven.com",
      "javascript:alert(1)",
    ];
    for (const candidate of untrusted) {
      expect(resolveAdminInviteOrigin([candidate], "https://daraven.com")).toBe(
        "https://daraven.com",
      );
      expect(buildAdminInviteUrl(token, candidate)).toBe(`${APP_URL}/admin/invite/${token}`);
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
