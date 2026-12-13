export const PLATFORM_ADMIN_ROLES = ["superadmin", "operations", "readonly"] as const;
export type PlatformAdminRole = (typeof PLATFORM_ADMIN_ROLES)[number];

export type PlatformAdminStatus = "active" | "suspended";

export type AdminCapabilities = {
  role: PlatformAdminRole;
  isSuperadmin: boolean;
  canOperate: boolean;
  isReadOnly: boolean;
  canManageAdminTeam: boolean;
  canManagePayouts: boolean;
  canDeleteUsers: boolean;
  canManageShopLifecycle: boolean;
  canTransferShopOwnership: boolean;
  canManageCountryPacks: boolean;
  canManageAffiliateDefaults: boolean;
  canSetupShops: boolean;
  canManagePromos: boolean;
  canManageAffiliates: boolean;
  canInviteStandardUsers: boolean;
};

export const PLATFORM_ADMIN_ROLE_META: Record<
  PlatformAdminRole,
  {
    label: string;
    shortLabel: string;
    description: string;
    tone: "navy" | "blue" | "slate";
  }
> = {
  superadmin: {
    label: "Superadmin",
    shortLabel: "Superadmin",
    description:
      "Full control across the Admin Portal, including team access, partner payouts, user deletion, shop deactivation, and country tax packs.",
    tone: "navy",
  },
  operations: {
    label: "Operations",
    shortLabel: "Operations",
    description:
      "Manage shops, onboarding setups, partner approvals, commissions, and promo codes without destructive or admin-team privileges.",
    tone: "blue",
  },
  readonly: {
    label: "Read-only",
    shortLabel: "Read-only",
    description:
      "View-only oversight across revenue, shops, users, partners, promos, country packs, and audit activity.",
    tone: "slate",
  },
};

export function normalizePlatformAdminRole(
  rawRole: unknown,
  options?: { hasAnySuperadmin?: boolean },
): PlatformAdminRole {
  const val = typeof rawRole === "string" ? rawRole.trim().toLowerCase() : "";
  if (val === "superadmin") return "superadmin";
  if (val === "operations" || val === "support") return "operations";
  if (val === "readonly" || val === "read_only" || val === "viewer") return "readonly";
  if (val === "admin") {
    return options?.hasAnySuperadmin === false ? "superadmin" : "operations";
  }
  return "readonly";
}

export function getAdminCapabilities(role: PlatformAdminRole): AdminCapabilities {
  const isSuperadmin = role === "superadmin";
  const canOperate = role === "superadmin" || role === "operations";
  const isReadOnly = role === "readonly";

  return {
    role,
    isSuperadmin,
    canOperate,
    isReadOnly,
    canManageAdminTeam: isSuperadmin,
    canManagePayouts: isSuperadmin,
    canDeleteUsers: isSuperadmin,
    canManageShopLifecycle: isSuperadmin,
    canTransferShopOwnership: isSuperadmin,
    canManageCountryPacks: isSuperadmin,
    canManageAffiliateDefaults: isSuperadmin,
    canSetupShops: canOperate,
    canManagePromos: canOperate,
    canManageAffiliates: canOperate,
    canInviteStandardUsers: canOperate,
  };
}
