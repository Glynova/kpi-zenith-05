/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";

import { getAdminCapabilities, normalizePlatformAdminRole } from "./admin-roles";
import {
  acceptAdminTeamInviteNewUser,
  acceptAdminTeamInviteSignedIn,
  assertPlatformAdminPermission,
  createAdminTeamInvite,
  listAdminTeamData,
  lookupAdminTeamInvite,
  promoteUserToPlatformAdmin,
  resolvePlatformAdminAccess,
  revokeAdminTeamInvite,
  revokeAdminTeamMember,
  rotateAdminTeamInvite,
  setAdminTeamMemberPassword,
  updateAdminTeamMember,
} from "./admin-team.server";
import { buildAdminInviteUrl, buildAdminLoginUrl } from "./invite-links";

type RowMap = Record<string, any[]>;

function createMockAdminDb(
  seed: RowMap = {},
  options?: { enforceLegacyRoleConstraint?: boolean; missingInvitesTable?: boolean },
) {
  const tables: RowMap = {
    platform_admins: [...(seed.platform_admins ?? [])],
    platform_admin_allowlist: [...(seed.platform_admin_allowlist ?? [])],
    platform_admin_invites: [...(seed.platform_admin_invites ?? [])],
    platform_admin_audit: [...(seed.platform_admin_audit ?? [])],
    platform_settings: [...(seed.platform_settings ?? [])],
    profiles: [...(seed.profiles ?? [])],
  };

  let idSeq = 1;
  const createdAuthUsers: any[] = [];
  const deletedAuthUsers: string[] = [];

  function matchFilters(row: any, filters: Array<(r: any) => boolean>) {
    return filters.every((fn) => fn(row));
  }

  function makeBuilder(table: string) {
    const filters: Array<(r: any) => boolean> = [];
    let pendingOp: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let payload: any = null;
    let onConflictCol = "id";

    const builder: any = {
      select() {
        return builder;
      },
      insert(rows: any) {
        pendingOp = "insert";
        payload = rows;
        return builder;
      },
      update(patch: any) {
        pendingOp = "update";
        payload = patch;
        return builder;
      },
      upsert(rows: any, opts?: { onConflict?: string }) {
        pendingOp = "upsert";
        payload = rows;
        onConflictCol = opts?.onConflict ?? "id";
        return builder;
      },
      delete() {
        pendingOp = "delete";
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      ilike(col: string, val: string) {
        const needle = String(val).toLowerCase();
        filters.push((r) => String(r[col] ?? "").toLowerCase() === needle);
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      async maybeSingle() {
        const res = await exec(false);
        return {
          data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data,
          error: res.error,
        };
      },
      async single() {
        const res = await exec(true);
        return {
          data: Array.isArray(res.data) ? (res.data[0] ?? null) : res.data,
          error: res.error,
        };
      },
      then(resolve: (v: any) => any, reject?: (e: any) => any) {
        return exec(false).then(resolve, reject);
      },
    };

    async function exec(singleRow: boolean) {
      if (table === "platform_admin_invites" && options?.missingInvitesTable) {
        return {
          data: null,
          error: {
            code: "42P01",
            message: 'relation "public.platform_admin_invites" does not exist',
          },
        };
      }

      const list = (tables[table] ??= []);

      if (pendingOp === "insert") {
        const items = Array.isArray(payload) ? payload : [payload];
        const created = items.map((item) => ({
          id: item.id ?? `${table}-${idSeq++}`,
          created_at: item.created_at ?? new Date().toISOString(),
          updated_at: item.updated_at ?? new Date().toISOString(),
          ...item,
        }));
        list.push(...created);
        return { data: singleRow ? created[0] : created, error: null };
      }

      if (pendingOp === "upsert") {
        const items = Array.isArray(payload) ? payload : [payload];
        if (
          table === "platform_admins" &&
          options?.enforceLegacyRoleConstraint &&
          items.some((i) => i.role !== "admin" && i.role !== "superadmin")
        ) {
          return {
            data: null,
            error: {
              code: "23514",
              message:
                'new row for relation "platform_admins" violates check constraint "platform_admins_role_check"',
            },
          };
        }
        const cols = onConflictCol.split(",").map((s) => s.trim());
        const out: any[] = [];
        for (const item of items) {
          if (table === "platform_admins" && item.status === "active") {
            const prof = tables.profiles.find((p) => p.id === item.user_id);
            const email = String(prof?.email ?? "").toLowerCase();
            const allowed = tables.platform_admin_allowlist.some(
              (a) => String(a.email).toLowerCase() === email,
            );
            if (!allowed) {
              return {
                data: null,
                error: {
                  code: "P0001",
                  message: "This account is not on the platform administrator allowlist",
                },
              };
            }
          }

          const existing = list.find((r) => cols.every((c) => r[c] === item[c]));
          if (existing) {
            Object.assign(existing, {
              ...item,
              updated_at: new Date().toISOString(),
            });
            out.push(existing);
          } else {
            const row = {
              id: item.id ?? `${table}-${idSeq++}`,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              ...item,
            };
            list.push(row);
            out.push(row);
          }
        }
        return { data: singleRow ? out[0] : out, error: null };
      }

      if (pendingOp === "update") {
        const matched = list.filter((r) => matchFilters(r, filters));
        for (const row of matched) {
          Object.assign(row, payload, { updated_at: new Date().toISOString() });
        }
        return { data: matched, error: null };
      }

      if (pendingOp === "delete") {
        tables[table] = list.filter((r) => !matchFilters(r, filters));
        return { data: null, error: null };
      }

      return { data: list.filter((r) => matchFilters(r, filters)), error: null };
    }

    return builder;
  }

  return {
    tables,
    createdAuthUsers,
    deletedAuthUsers,
    from(table: string) {
      return makeBuilder(table);
    },
    auth: {
      admin: {
        listUsers: vi.fn(async () => ({
          data: {
            users: tables.profiles.map((p) => ({
              id: p.id,
              email: p.email,
              user_metadata: { full_name: p.full_name },
            })),
          },
          error: null,
        })),
        getUserById: vi.fn(async (uid: string) => {
          const prof = tables.profiles.find((p) => p.id === uid);
          return prof
            ? {
                data: {
                  user: {
                    id: prof.id,
                    email: prof.email,
                    user_metadata: { full_name: prof.full_name },
                  },
                },
                error: null,
              }
            : { data: { user: null }, error: { message: "not found" } };
        }),
        createUser: vi.fn(async ({ email, user_metadata }: any) => {
          const user = {
            id: `auth-${idSeq++}`,
            email,
            user_metadata,
          };
          createdAuthUsers.push(user);
          tables.profiles.push({
            id: user.id,
            email,
            full_name: user_metadata?.full_name ?? null,
          });
          return { data: { user }, error: null };
        }),
        updateUserById: vi.fn(async (uid: string, attrs: any) => {
          const prof = tables.profiles.find((p) => p.id === uid);
          if (!prof) {
            return { data: { user: null }, error: { message: "Auth user not found" } };
          }
          if (typeof attrs?.user_metadata?.full_name === "string") {
            prof.full_name = attrs.user_metadata.full_name;
          }
          return {
            data: {
              user: {
                id: prof.id,
                email: prof.email,
                user_metadata: { full_name: prof.full_name },
              },
            },
            error: null,
          };
        }),
        deleteUser: vi.fn(async (uid: string) => {
          deletedAuthUsers.push(uid);
          return { data: {}, error: null };
        }),
      },
    },
  };
}

describe("admin roles & capability matrix", () => {
  it("normalizes canonical and legacy roles accurately", () => {
    expect(normalizePlatformAdminRole("superadmin")).toBe("superadmin");
    expect(normalizePlatformAdminRole("operations")).toBe("operations");
    expect(normalizePlatformAdminRole("readonly")).toBe("readonly");
    expect(normalizePlatformAdminRole("admin", { hasAnySuperadmin: true })).toBe("operations");
    expect(normalizePlatformAdminRole("admin", { hasAnySuperadmin: false })).toBe("superadmin");
  });

  it("restricts sensitive capabilities strictly to Superadmin", () => {
    const superCaps = getAdminCapabilities("superadmin");
    expect(superCaps.canManageAdminTeam).toBe(true);
    expect(superCaps.canManagePayouts).toBe(true);
    expect(superCaps.canDeleteUsers).toBe(true);
    expect(superCaps.canManageShopLifecycle).toBe(true);
    expect(superCaps.canManageCountryPacks).toBe(true);

    const opsCaps = getAdminCapabilities("operations");
    expect(opsCaps.canOperate).toBe(true);
    expect(opsCaps.canSetupShops).toBe(true);
    expect(opsCaps.canManagePromos).toBe(true);
    expect(opsCaps.canManageAffiliates).toBe(true);
    expect(opsCaps.canManageAdminTeam).toBe(false);
    expect(opsCaps.canManagePayouts).toBe(false);
    expect(opsCaps.canDeleteUsers).toBe(false);
    expect(opsCaps.canManageShopLifecycle).toBe(false);
    expect(opsCaps.canManageCountryPacks).toBe(false);

    const roCaps = getAdminCapabilities("readonly");
    expect(roCaps.isReadOnly).toBe(true);
    expect(roCaps.canOperate).toBe(false);
    expect(roCaps.canSetupShops).toBe(false);
    expect(roCaps.canManageAdminTeam).toBe(false);
  });
});

describe("admin team promotion, permissions & lockout guards", () => {
  it("promotes an existing registered user with allowlist sync and enforces tier checks", async () => {
    const admin = createMockAdminDb({
      profiles: [
        { id: "sa-1", email: "founder@daraven.com", full_name: "Founder" },
        { id: "u-2", email: "ops@daraven.com", full_name: "Ops Lead" },
        { id: "u-3", email: "auditor@daraven.com", full_name: "External Auditor" },
      ],
      platform_admin_allowlist: [{ email: "founder@daraven.com" }],
      platform_admins: [{ user_id: "sa-1", role: "superadmin", status: "active" }],
    });

    await promoteUserToPlatformAdmin(admin, "sa-1", {
      targetUserId: "u-2",
      role: "operations",
    });
    await promoteUserToPlatformAdmin(admin, "sa-1", {
      targetUserId: "u-3",
      role: "readonly",
    });

    expect(admin.tables.platform_admin_allowlist.some((a) => a.email === "ops@daraven.com")).toBe(
      true,
    );
    expect(
      admin.tables.platform_admin_allowlist.some((a) => a.email === "auditor@daraven.com"),
    ).toBe(true);

    const opsAccess = await resolvePlatformAdminAccess(admin, "u-2");
    expect(opsAccess?.role).toBe("operations");

    await expect(assertPlatformAdminPermission(admin, "u-2", "operations")).resolves.toBeTruthy();
    await expect(assertPlatformAdminPermission(admin, "u-2", "superadmin")).rejects.toThrow(
      /Superadmin/i,
    );

    await expect(assertPlatformAdminPermission(admin, "u-3", "readonly")).resolves.toBeTruthy();
    await expect(assertPlatformAdminPermission(admin, "u-3", "operations")).rejects.toThrow(
      /Read-only/i,
    );

    // Non-superadmins cannot promote or revoke teammates
    await expect(
      promoteUserToPlatformAdmin(admin, "u-2", { targetUserId: "u-3", role: "superadmin" }),
    ).rejects.toThrow(/Superadmin/i);
    await expect(revokeAdminTeamMember(admin, "u-3", "u-2")).rejects.toThrow(/Superadmin/i);
  });

  it("prevents demoting, suspending, or removing the last active Superadmin", async () => {
    const admin = createMockAdminDb({
      profiles: [
        { id: "sa-1", email: "founder@daraven.com", full_name: "Founder" },
        { id: "ops-1", email: "ops@daraven.com", full_name: "Ops Lead" },
      ],
      platform_admin_allowlist: [{ email: "founder@daraven.com" }, { email: "ops@daraven.com" }],
      platform_admins: [
        { user_id: "sa-1", role: "superadmin", status: "active" },
        { user_id: "ops-1", role: "operations", status: "active" },
      ],
    });

    await expect(
      updateAdminTeamMember(admin, "sa-1", { targetUserId: "sa-1", role: "operations" }),
    ).rejects.toThrow(/last active Superadmin|At least one active Superadmin/i);

    await expect(
      updateAdminTeamMember(admin, "sa-1", { targetUserId: "sa-1", status: "suspended" }),
    ).rejects.toThrow(/cannot suspend your own/i);

    await expect(revokeAdminTeamMember(admin, "sa-1", "sa-1")).rejects.toThrow(
      /cannot remove your own/i,
    );

    // Revoking ops-1 removes both platform_admins and platform_admin_allowlist
    await revokeAdminTeamMember(admin, "sa-1", "ops-1");
    expect(admin.tables.platform_admins.some((r) => r.user_id === "ops-1")).toBe(false);
    expect(admin.tables.platform_admin_allowlist.some((a) => a.email === "ops@daraven.com")).toBe(
      false,
    );
  });

  it("falls back cleanly on un-migrated role check constraints while preserving exact tiers", async () => {
    const admin = createMockAdminDb(
      {
        profiles: [
          { id: "sa-1", email: "founder@daraven.com", full_name: "Founder" },
          { id: "u-2", email: "viewer@daraven.com", full_name: "Viewer" },
        ],
        platform_admin_allowlist: [{ email: "founder@daraven.com" }],
        platform_admins: [{ user_id: "sa-1", role: "superadmin", status: "active" }],
      },
      { enforceLegacyRoleConstraint: true, missingInvitesTable: true },
    );

    await promoteUserToPlatformAdmin(admin, "sa-1", {
      targetUserId: "u-2",
      role: "readonly",
    });

    const access = await resolvePlatformAdminAccess(admin, "u-2");
    expect(access?.role).toBe("readonly");
    expect(access?.capabilities.canOperate).toBe(false);

    const inviteRes = await createAdminTeamInvite(admin, "sa-1", {
      email: "newops@daraven.com",
      fullName: "New Ops",
      role: "operations",
      appUrl: "https://daraven.com",
    });
    expect(inviteRes.inviteLink).toMatch(
      /^https:\/\/daraven\.com\/admin\/login\?invite=[a-f0-9]{64}$/,
    );

    const listed = await listAdminTeamData(admin, "sa-1");
    expect(listed.migrationPending).toBe(true);
    expect(listed.invites).toHaveLength(1);
    expect(listed.invites[0].email).toBe("newops@daraven.com");
  });
});

describe("admin email invite lifecycle & verification", () => {
  it("creates, rotates, revokes, and accepts canonical APP_URL admin invites", async () => {
    const admin = createMockAdminDb({
      profiles: [
        { id: "sa-1", email: "founder@daraven.com", full_name: "Founder" },
        { id: "existing-1", email: "finance@daraven.com", full_name: "Finance Lead" },
      ],
      platform_admin_allowlist: [{ email: "founder@daraven.com" }],
      platform_admins: [{ user_id: "sa-1", role: "superadmin", status: "active" }],
    });

    const created = await createAdminTeamInvite(admin, "sa-1", {
      email: "finance@daraven.com",
      fullName: "Finance Lead",
      role: "readonly",
    });
    expect(created.activatedImmediately).toBe(false);
    expect(created.hasAccount).toBe(true);
    if (created.activatedImmediately) throw new Error("Expected invite link mode");
    const token1 = (created.inviteLink ?? "").split("?invite=")[1];
    expect(created.inviteLink).toBe(buildAdminInviteUrl(token1, "https://daraven.com"));

    const lookup1 = await lookupAdminTeamInvite(admin, token1);
    expect(lookup1.valid).toBe(true);
    if (lookup1.valid) {
      expect(lookup1.email).toBe("finance@daraven.com");
      expect(lookup1.role).toBe("readonly");
      expect(lookup1.hasAccount).toBe(true);
    }

    // Rotate invalidates the previous token
    const rotated = await rotateAdminTeamInvite(admin, "sa-1", created.inviteId ?? "");
    const token2 = rotated.inviteLink.split("?invite=")[1];
    expect(token2).not.toBe(token1);
    expect((await lookupAdminTeamInvite(admin, token1)).valid).toBe(false);
    expect((await lookupAdminTeamInvite(admin, token2)).valid).toBe(true);

    // Mismatched email cannot accept the invite
    const mismatch = await acceptAdminTeamInviteSignedIn(
      admin,
      { userId: "other-user", email: "stranger@example.com", emailVerified: true },
      token2,
    );
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.code).toBe("email_mismatch");

    // Matching email accepts cleanly and syncs allowlist + role
    const accepted = await acceptAdminTeamInviteSignedIn(
      admin,
      { userId: "existing-1", email: "finance@daraven.com", emailVerified: true },
      token2,
    );
    expect(accepted).toEqual({ ok: true, role: "readonly" });
    const access = await resolvePlatformAdminAccess(admin, "existing-1");
    expect(access?.role).toBe("readonly");
    expect(
      admin.tables.platform_admin_allowlist.some((a) => a.email === "finance@daraven.com"),
    ).toBe(true);

    // Second invite can be revoked before acceptance
    const created2 = await createAdminTeamInvite(admin, "sa-1", {
      email: "temp@daraven.com",
      role: "operations",
    });
    if (created2.activatedImmediately) throw new Error("Expected invite link mode");
    await revokeAdminTeamInvite(admin, "sa-1", created2.inviteId ?? "");
    const revokedToken = (created2.inviteLink ?? "").split("?invite=")[1];
    const revokedLookup = await lookupAdminTeamInvite(admin, revokedToken);
    expect(revokedLookup.valid).toBe(false);
    expect(revokedLookup.status).toBe("revoked");

    // New user signup route rejects invalid token cleanly
    const badSignup = await acceptAdminTeamInviteNewUser(admin, {
      token: revokedToken,
      email: "temp@daraven.com",
      password: "Password123!",
      fullName: "Temp Ops",
    });
    expect(badSignup.ok).toBe(false);
  });

  it("always points Admin Team invite links to https://daraven.com even from preview environments", async () => {
    const admin = createMockAdminDb({
      profiles: [{ id: "sa-1", email: "founder@daraven.com", full_name: "Founder" }],
      platform_admin_allowlist: [{ email: "founder@daraven.com" }],
      platform_admins: [{ user_id: "sa-1", role: "superadmin", status: "active" }],
    });

    const lovableOrigin = "https://id-preview--c5cdce3b-6d7c-40eb-9e3a-30c3cb8fa501.lovable.app";
    const createdPreview = await createAdminTeamInvite(admin, "sa-1", {
      email: "preview-ops@daraven.com",
      role: "operations",
      appUrl: lovableOrigin,
    });
    expect(createdPreview.inviteLink).toMatch(
      /^https:\/\/daraven\.com\/admin\/login\?invite=[a-f0-9]{64}$/,
    );

    const aistudioOrigin = "https://ais-pre-b7mvzxtudi5dzzyypvib4k-262704072505.asia-east1.run.app";
    const rotatedPreview = await rotateAdminTeamInvite(
      admin,
      "sa-1",
      createdPreview.inviteId ?? "",
      aistudioOrigin,
    );
    expect(rotatedPreview.inviteLink).toMatch(
      /^https:\/\/daraven\.com\/admin\/login\?invite=[a-f0-9]{64}$/,
    );

    const spoofed = await rotateAdminTeamInvite(
      admin,
      "sa-1",
      createdPreview.inviteId ?? "",
      "https://phishing-site.example",
    );
    expect(spoofed.inviteLink).toMatch(
      /^https:\/\/daraven\.com\/admin\/login\?invite=[a-f0-9]{64}$/,
    );
  });
});

describe("superadmin direct password provisioning & reset", () => {
  it("activates a brand-new teammate immediately when a password is supplied on invite", async () => {
    const admin = createMockAdminDb({
      profiles: [{ id: "sa-1", email: "founder@daraven.com", full_name: "Founder" }],
      platform_admin_allowlist: [{ email: "founder@daraven.com" }],
      platform_admins: [{ user_id: "sa-1", role: "superadmin", status: "active" }],
    });

    // Seed a stale pending invite for the same email to verify cleanup
    const pendingInvite = await createAdminTeamInvite(admin, "sa-1", {
      email: "cashier-lead@daraven.com",
      role: "readonly",
    });
    expect(pendingInvite.activatedImmediately).toBe(false);

    const secretPassword = "StrongAdminPassword!99";
    const res = await createAdminTeamInvite(admin, "sa-1", {
      email: "cashier-lead@daraven.com",
      fullName: "Cashier Lead",
      role: "operations",
      password: secretPassword,
      appUrl: "https://id-preview--abc.lovable.app",
    });

    expect(res.activatedImmediately).toBe(true);
    expect(res.inviteLink).toBeNull();
    expect(res.loginUrl).toBe(buildAdminLoginUrl("https://daraven.com"));
    expect(admin.auth.admin.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "cashier-lead@daraven.com",
        password: secretPassword,
        email_confirm: true,
      }),
    );

    const access = await resolvePlatformAdminAccess(admin, res.userId ?? "");
    expect(access?.role).toBe("operations");
    expect(
      admin.tables.platform_admin_allowlist.some((a) => a.email === "cashier-lead@daraven.com"),
    ).toBe(true);
    expect(
      admin.tables.platform_admin_invites.some(
        (i) => i.email === "cashier-lead@daraven.com" && i.status === "pending",
      ),
    ).toBe(false);

    // Ensure plaintext passwords are never persisted in audit, invites, or fallback settings
    const serializedTables = JSON.stringify(admin.tables);
    expect(serializedTables).not.toContain(secretPassword);
  });

  it("updates an existing non-admin account when invited with a password or promoted with a password", async () => {
    const admin = createMockAdminDb({
      profiles: [
        { id: "sa-1", email: "founder@daraven.com", full_name: "Founder" },
        { id: "u-existing", email: "ops2@daraven.com", full_name: "Ops Two" },
        { id: "u-promote", email: "audit2@daraven.com", full_name: "Audit Two" },
      ],
      platform_admin_allowlist: [{ email: "founder@daraven.com" }],
      platform_admins: [{ user_id: "sa-1", role: "superadmin", status: "active" }],
    });

    const inviteRes = await createAdminTeamInvite(admin, "sa-1", {
      email: "ops2@daraven.com",
      role: "operations",
      password: "ExistingUserPass!12",
    });
    expect(inviteRes.activatedImmediately).toBe(true);
    expect(inviteRes.userId).toBe("u-existing");
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith("u-existing", {
      password: "ExistingUserPass!12",
      email_confirm: true,
    });

    const promoteRes = await promoteUserToPlatformAdmin(admin, "sa-1", {
      targetUserId: "u-promote",
      role: "readonly",
      password: "PromoteUserPass!34",
    });
    expect(promoteRes.passwordUpdated).toBe(true);
    expect(promoteRes.loginUrl).toBe(buildAdminLoginUrl("https://daraven.com"));
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith("u-promote", {
      password: "PromoteUserPass!34",
      email_confirm: true,
    });
  });

  it("rejects short passwords and restricts direct member password resets to Superadmins", async () => {
    const admin = createMockAdminDb({
      profiles: [
        { id: "sa-1", email: "founder@daraven.com", full_name: "Founder" },
        { id: "ops-1", email: "ops@daraven.com", full_name: "Ops Lead" },
      ],
      platform_admin_allowlist: [{ email: "founder@daraven.com" }, { email: "ops@daraven.com" }],
      platform_admins: [
        { user_id: "sa-1", role: "superadmin", status: "active" },
        { user_id: "ops-1", role: "operations", status: "active" },
      ],
    });

    await expect(
      createAdminTeamInvite(admin, "sa-1", {
        email: "short@daraven.com",
        role: "operations",
        password: "short",
      }),
    ).rejects.toThrow(/at least 8 characters/i);

    await expect(
      setAdminTeamMemberPassword(admin, "ops-1", {
        targetUserId: "ops-1",
        password: "NewPassword!99",
      }),
    ).rejects.toThrow(/Superadmin/i);

    const resetRes = await setAdminTeamMemberPassword(admin, "sa-1", {
      targetUserId: "ops-1",
      password: "ResetBySuperadmin!99",
    });
    expect(resetRes).toEqual({
      ok: true,
      userId: "ops-1",
      email: "ops@daraven.com",
      loginUrl: buildAdminLoginUrl("https://daraven.com"),
    });
    expect(admin.auth.admin.updateUserById).toHaveBeenCalledWith("ops-1", {
      password: "ResetBySuperadmin!99",
      email_confirm: true,
    });
    expect(JSON.stringify(admin.tables)).not.toContain("ResetBySuperadmin!99");
  });
});
