/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from "zod";
import {
  EXPECTED_SUPABASE_PROJECT_ID,
  extractSupabaseProjectId,
  readConfiguredEnv,
} from "@/lib/env";

export const PRODUCT_IMAGES_BUCKET = "product-images";
export const BACKUPS_BUCKET = "backups";
export const EXPECTED_PROJECT_ID = EXPECTED_SUPABASE_PROJECT_ID;
export const EXPECTED_SUPABASE_URL = `https://${EXPECTED_PROJECT_ID}.supabase.co`;

export type SupabaseEnvReport = {
  projectId: string | null;
  projectIdFromUrl: string | null;
  url: string | null;
  matchesExpectedProject: boolean;
  projectMismatch: boolean;
  clientUrlConfigured: boolean;
  clientKeyConfigured: boolean;
  serverUrlConfigured: boolean;
  serverPublishableConfigured: boolean;
  serviceRoleConfigured: boolean;
  clientReady: boolean;
  serverAuthReady: boolean;
  adminReady: boolean;
  missing: string[];
};

/**
 * Inspects client and server Supabase environment variables without exposing secret values.
 */
export function inspectSupabaseEnv(
  env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
): SupabaseEnvReport {
  const clientUrl = readConfiguredEnv(env.VITE_SUPABASE_URL);
  const clientKey = readConfiguredEnv(env.VITE_SUPABASE_PUBLISHABLE_KEY);
  const serverUrl = readConfiguredEnv(env.SUPABASE_URL);
  const serverPub = readConfiguredEnv(env.SUPABASE_PUBLISHABLE_KEY);
  const serviceRole = readConfiguredEnv(env.SUPABASE_SERVICE_ROLE_KEY);
  const url = serverUrl ?? clientUrl ?? null;
  const projectIdFromUrl = extractSupabaseProjectId(url);
  const projectId =
    readConfiguredEnv(env.SUPABASE_PROJECT_ID) ??
    readConfiguredEnv(env.VITE_SUPABASE_PROJECT_ID) ??
    projectIdFromUrl ??
    null;
  const matchesExpectedProject =
    projectIdFromUrl === EXPECTED_PROJECT_ID &&
    (!projectId || projectId.toLowerCase() === EXPECTED_PROJECT_ID);
  const projectMismatch = Boolean(
    (projectIdFromUrl && projectIdFromUrl !== EXPECTED_PROJECT_ID) ||
    (projectId && projectId.toLowerCase() !== EXPECTED_PROJECT_ID) ||
    (url && !projectIdFromUrl),
  );

  const missing: string[] = [];
  if (!serverUrl) missing.push("SUPABASE_URL");
  if (!serverPub) missing.push("SUPABASE_PUBLISHABLE_KEY");
  if (!serviceRole) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!clientUrl) missing.push("VITE_SUPABASE_URL");
  if (!clientKey) missing.push("VITE_SUPABASE_PUBLISHABLE_KEY");

  return {
    projectId,
    projectIdFromUrl,
    url,
    matchesExpectedProject,
    projectMismatch,
    clientUrlConfigured: Boolean(clientUrl),
    clientKeyConfigured: Boolean(clientKey),
    serverUrlConfigured: Boolean(serverUrl),
    serverPublishableConfigured: Boolean(serverPub),
    serviceRoleConfigured: Boolean(serviceRole),
    clientReady: Boolean((clientUrl || serverUrl) && (clientKey || serverPub)),
    serverAuthReady: Boolean(serverUrl && serverPub),
    adminReady: Boolean(serverUrl && serviceRole),
    missing,
  };
}

/**
 * Validates that a Storage object key contains no path traversal or unsafe prefixing.
 */
export function validateStorageObjectPath(objectPath: string): string | null {
  const trimmed = objectPath.trim();
  if (!trimmed || trimmed.includes("\0") || trimmed.includes("\\")) return null;
  if (trimmed.startsWith("/") || trimmed.endsWith("/")) return null;
  const segments = trimmed.split("/");
  if (segments.some((s) => !s || s === "." || s === "..")) return null;
  return trimmed;
}

export function isExternalMediaUrl(value?: string | null): boolean {
  if (!value) return false;
  return /^(https?:|data:|blob:)/i.test(value.trim());
}

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;
const LOGO_HINT_RE =
  /(?:^|\/)(?:logos?|brands?|emblems?|icons?|avatars?)(?:\/|[_.-]|$)|logo|brand/i;

/**
 * Extracts a canonical relative object path inside `product-images` from a raw key,
 * `product-images/...` prefix, or a Supabase Storage URL.
 */
export function extractBucketObjectPath(value?: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || /^(data:|blob:)/i.test(trimmed)) return null;

  let candidate = trimmed;

  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      const match = parsed.pathname.match(
        /\/storage\/v1\/object\/(?:public|sign|authenticated)\/product-images\/(.+)$/i,
      );
      if (!match?.[1]) return null;
      candidate = decodeURIComponent(match[1]);
    } catch {
      return null;
    }
  } else {
    candidate = candidate.split("?")[0]?.split("#")[0] ?? candidate;
  }

  candidate = candidate.replace(/^\/+/, "");
  if (candidate.startsWith(`${PRODUCT_IMAGES_BUCKET}/`)) {
    candidate = candidate.slice(PRODUCT_IMAGES_BUCKET.length + 1);
  }
  candidate = candidate.replace(/^\/+/, "");

  return validateStorageObjectPath(candidate);
}

/**
 * Picks the most likely business logo object path inside `{businessId}/...`
 * while excluding paths already claimed by products or expenses.
 */
export function pickBusinessLogoCandidate(params: {
  businessId: string;
  objectPaths: string[];
  excludedPaths?: Iterable<string | null | undefined>;
}): string | null {
  const { businessId, objectPaths, excludedPaths } = params;
  if (!businessId) return null;

  const excluded = new Set<string>();
  if (excludedPaths) {
    for (const raw of excludedPaths) {
      const normalized = extractBucketObjectPath(raw);
      if (normalized) excluded.add(normalized);
      else if (raw && raw.trim()) excluded.add(raw.trim());
    }
  }

  const prefix = `${businessId}/`;
  const unclaimed = objectPaths
    .map((p) => extractBucketObjectPath(p) ?? p.trim())
    .filter(
      (p) =>
        p.startsWith(prefix) &&
        IMAGE_EXT_RE.test(p) &&
        !excluded.has(p) &&
        !p.endsWith("/.emptyFolderPlaceholder"),
    );

  if (unclaimed.length === 0) return null;

  const explicitLogos = unclaimed.filter((p) => LOGO_HINT_RE.test(p.slice(prefix.length)));
  if (explicitLogos.length > 0) {
    const rootExplicit = explicitLogos.find((p) => !p.slice(prefix.length).includes("/"));
    return rootExplicit ?? explicitLogos[0];
  }

  const rootUnclaimed = unclaimed.filter((p) => !p.slice(prefix.length).includes("/"));
  if (unclaimed.length === 1 && rootUnclaimed.length === 1) {
    return rootUnclaimed[0];
  }

  return null;
}

export type AuthUserRecord = {
  id: string;
  email: string | null;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, any> | null;
  created_at?: string | null;
};

export type BackendSnapshot = {
  authUsers: AuthUserRecord[];
  profiles: Record<string, any>[];
  businesses: Record<string, any>[];
  userBusinesses: Record<string, any>[];
  businessSettings: Record<string, any>[];
  businessCompliance: Record<string, any>[];
  businessOnboarding: Record<string, any>[];
  warehouses: Record<string, any>[];
  subscriptions: Record<string, any>[];
  subscriptionPlans: Record<string, any>[];
  platformAdminAllowlist: Record<string, any>[];
  platformAdmins: Record<string, any>[];
  affiliateApplications: Record<string, any>[];
  affiliatePartners: Record<string, any>[];
  affiliateReferrals: Record<string, any>[];
  affiliateCommissions: Record<string, any>[];
  affiliatePayouts: Record<string, any>[];
  products: Record<string, any>[];
  expenses: Record<string, any>[];
  storageBuckets: { id: string; name: string; public?: boolean }[];
  productImageObjects: string[];
  backupObjects: string[];
};

export type SyncAuditReport = {
  counts: {
    authUsers: number;
    profiles: number;
    businesses: number;
    memberships: number;
    warehouses: number;
    subscriptions: number;
    platformAdmins: number;
    affiliatePartners: number;
    products: number;
    expenses: number;
    productImageObjects: number;
    backupObjects: number;
  };
  issues: {
    authUsersWithoutProfile: { id: string; email: string | null }[];
    orphanProfiles: { id: string; email: string | null }[];
    businessesMissingOwner: { id: string; name: string; created_by: string }[];
    orphanMemberships: { id: string; user_id: string; business_id: string }[];
    businessesMissingSettings: { id: string; name: string }[];
    businessesMissingCompliance: { id: string; name: string }[];
    businessesMissingOnboarding: { id: string; name: string }[];
    businessesMissingWarehouse: { id: string; name: string }[];
    businessesMissingSubscription: { id: string; name: string }[];
    allowlistedAdminsMissingRole: { email: string; userId: string }[];
    adminsNotAllowlisted: { userId: string; email: string | null }[];
    approvedAffiliatesMissingPartner: { applicationId: string; userId: string; email: string }[];
    orphanReferrals: { id: string; partner_id: string; business_id: string | null }[];
    missingStorageBuckets: string[];
    brokenMediaRefs: {
      table: "products" | "expenses" | "businesses";
      id: string;
      businessId: string;
      path: string;
    }[];
    unreferencedStorageObjects: string[];
  };
  healthy: boolean;
};

function normEmail(v: unknown): string {
  return typeof v === "string" ? v.trim().toLowerCase() : "";
}

function normText(v: unknown): string {
  return typeof v === "string" ? v.trim().toLowerCase() : "";
}

export function auditBackendState(snapshot: BackendSnapshot): SyncAuditReport {
  const authById = new Map(snapshot.authUsers.map((u) => [u.id, u]));
  const authByEmail = new Map(
    snapshot.authUsers.filter((u) => normEmail(u.email)).map((u) => [normEmail(u.email), u]),
  );
  const profileById = new Map(snapshot.profiles.map((p) => [String(p.id), p]));
  const businessById = new Map(snapshot.businesses.map((b) => [String(b.id), b]));

  const authUsersWithoutProfile = snapshot.authUsers
    .filter((u) => !profileById.has(u.id))
    .map((u) => ({ id: u.id, email: u.email ?? null }));

  const orphanProfiles = snapshot.profiles
    .filter((p) => !authById.has(String(p.id)))
    .map((p) => ({ id: String(p.id), email: (p.email as string | null) ?? null }));

  const membershipSet = new Set(
    snapshot.userBusinesses.map((m) => `${String(m.business_id)}:${String(m.user_id)}`),
  );

  const businessesMissingOwner = snapshot.businesses
    .filter(
      (b) =>
        b.created_by &&
        authById.has(String(b.created_by)) &&
        !membershipSet.has(`${String(b.id)}:${String(b.created_by)}`),
    )
    .map((b) => ({
      id: String(b.id),
      name: String(b.name ?? ""),
      created_by: String(b.created_by),
    }));

  const orphanMemberships = snapshot.userBusinesses
    .filter((m) => !businessById.has(String(m.business_id)) || !authById.has(String(m.user_id)))
    .map((m) => ({
      id: String(m.id ?? ""),
      user_id: String(m.user_id),
      business_id: String(m.business_id),
    }));

  const settingsBiz = new Set(snapshot.businessSettings.map((r) => String(r.business_id)));
  const complianceBiz = new Set(snapshot.businessCompliance.map((r) => String(r.business_id)));
  const onboardingBiz = new Set(snapshot.businessOnboarding.map((r) => String(r.business_id)));
  const warehouseBiz = new Set(
    snapshot.warehouses.filter((w) => w.is_active !== false).map((r) => String(r.business_id)),
  );
  const subscriptionBiz = new Set(snapshot.subscriptions.map((r) => String(r.business_id)));

  const businessesMissingSettings = snapshot.businesses
    .filter((b) => !settingsBiz.has(String(b.id)))
    .map((b) => ({ id: String(b.id), name: String(b.name ?? "") }));

  const businessesMissingCompliance = snapshot.businesses
    .filter((b) => !complianceBiz.has(String(b.id)))
    .map((b) => ({ id: String(b.id), name: String(b.name ?? "") }));

  const businessesMissingOnboarding = snapshot.businesses
    .filter((b) => !onboardingBiz.has(String(b.id)))
    .map((b) => ({ id: String(b.id), name: String(b.name ?? "") }));

  const businessesMissingWarehouse = snapshot.businesses
    .filter((b) => !warehouseBiz.has(String(b.id)))
    .map((b) => ({ id: String(b.id), name: String(b.name ?? "") }));

  const businessesMissingSubscription = snapshot.businesses
    .filter((b) => !subscriptionBiz.has(String(b.id)))
    .map((b) => ({ id: String(b.id), name: String(b.name ?? "") }));

  const adminUserIds = new Set(snapshot.platformAdmins.map((a) => String(a.user_id)));
  const allowlistEmails = new Set(
    snapshot.platformAdminAllowlist.map((a) => normEmail(a.email)).filter(Boolean),
  );

  const allowlistedAdminsMissingRole = snapshot.platformAdminAllowlist
    .map((a) => {
      const email = normEmail(a.email);
      const user = authByEmail.get(email);
      return user && !adminUserIds.has(user.id) ? { email, userId: user.id } : null;
    })
    .filter((x): x is { email: string; userId: string } => x !== null);

  const adminsNotAllowlisted = snapshot.platformAdmins
    .filter((a) => {
      const u = authById.get(String(a.user_id));
      const email = normEmail(u?.email ?? profileById.get(String(a.user_id))?.email);
      return !email || !allowlistEmails.has(email);
    })
    .map((a) => {
      const u = authById.get(String(a.user_id));
      return {
        userId: String(a.user_id),
        email: u?.email ?? (profileById.get(String(a.user_id))?.email as string | null) ?? null,
      };
    });

  const partnerUserIds = new Set(snapshot.affiliatePartners.map((p) => String(p.user_id)));
  const partnerIds = new Set(snapshot.affiliatePartners.map((p) => String(p.id)));

  const approvedAffiliatesMissingPartner = snapshot.affiliateApplications
    .filter((app) => app.status === "approved" && !partnerUserIds.has(String(app.user_id)))
    .map((app) => ({
      applicationId: String(app.id),
      userId: String(app.user_id),
      email: String(app.email ?? ""),
    }));

  const orphanReferrals = snapshot.affiliateReferrals
    .filter(
      (r) =>
        !partnerIds.has(String(r.partner_id)) ||
        (r.business_id != null && !businessById.has(String(r.business_id))),
    )
    .map((r) => ({
      id: String(r.id),
      partner_id: String(r.partner_id),
      business_id: (r.business_id as string | null) ?? null,
    }));

  const bucketIds = new Set(snapshot.storageBuckets.map((b) => b.id));
  const missingStorageBuckets = [PRODUCT_IMAGES_BUCKET, BACKUPS_BUCKET].filter(
    (b) => !bucketIds.has(b),
  );

  const storageSet = new Set(snapshot.productImageObjects);
  const referencedStorage = new Set<string>();
  const brokenMediaRefs: SyncAuditReport["issues"]["brokenMediaRefs"] = [];

  for (const p of snapshot.products) {
    const refs = new Set<string>();
    if (typeof p.image_url === "string" && p.image_url.trim()) refs.add(p.image_url.trim());
    if (Array.isArray(p.image_urls)) {
      for (const item of p.image_urls) {
        if (typeof item === "string" && item.trim()) refs.add(item.trim());
      }
    }
    for (const ref of refs) {
      if (isExternalMediaUrl(ref)) continue;
      const safe = validateStorageObjectPath(ref);
      if (safe) referencedStorage.add(safe);
      if (!safe || !storageSet.has(safe)) {
        brokenMediaRefs.push({
          table: "products",
          id: String(p.id),
          businessId: String(p.business_id),
          path: ref,
        });
      }
    }
  }

  for (const e of snapshot.expenses) {
    const ref = typeof e.attachment_url === "string" ? e.attachment_url.trim() : "";
    if (!ref || isExternalMediaUrl(ref)) continue;
    const safe = validateStorageObjectPath(ref);
    if (safe) referencedStorage.add(safe);
    if (!safe || !storageSet.has(safe)) {
      brokenMediaRefs.push({
        table: "expenses",
        id: String(e.id),
        businessId: String(e.business_id),
        path: ref,
      });
    }
  }

  for (const b of snapshot.businesses) {
    const ref = typeof b.logo_url === "string" ? b.logo_url.trim() : "";
    if (!ref) continue;
    const bucketPath = extractBucketObjectPath(ref);
    if (!bucketPath && isExternalMediaUrl(ref)) continue;
    const safe = bucketPath ?? validateStorageObjectPath(ref);
    if (safe) referencedStorage.add(safe);
    if (!safe || !storageSet.has(safe)) {
      brokenMediaRefs.push({
        table: "businesses",
        id: String(b.id),
        businessId: String(b.id),
        path: ref,
      });
    }
  }

  const unreferencedStorageObjects = snapshot.productImageObjects.filter(
    (obj) => !referencedStorage.has(obj),
  );

  const issues = {
    authUsersWithoutProfile,
    orphanProfiles,
    businessesMissingOwner,
    orphanMemberships,
    businessesMissingSettings,
    businessesMissingCompliance,
    businessesMissingOnboarding,
    businessesMissingWarehouse,
    businessesMissingSubscription,
    allowlistedAdminsMissingRole,
    adminsNotAllowlisted,
    approvedAffiliatesMissingPartner,
    orphanReferrals,
    missingStorageBuckets,
    brokenMediaRefs,
    unreferencedStorageObjects,
  };

  const healthy =
    authUsersWithoutProfile.length === 0 &&
    orphanProfiles.length === 0 &&
    businessesMissingOwner.length === 0 &&
    orphanMemberships.length === 0 &&
    businessesMissingSettings.length === 0 &&
    businessesMissingCompliance.length === 0 &&
    businessesMissingOnboarding.length === 0 &&
    businessesMissingWarehouse.length === 0 &&
    missingStorageBuckets.length === 0 &&
    brokenMediaRefs.length === 0 &&
    approvedAffiliatesMissingPartner.length === 0;

  return {
    counts: {
      authUsers: snapshot.authUsers.length,
      profiles: snapshot.profiles.length,
      businesses: snapshot.businesses.length,
      memberships: snapshot.userBusinesses.length,
      warehouses: snapshot.warehouses.length,
      subscriptions: snapshot.subscriptions.length,
      platformAdmins: snapshot.platformAdmins.length,
      affiliatePartners: snapshot.affiliatePartners.length,
      products: snapshot.products.length,
      expenses: snapshot.expenses.length,
      productImageObjects: snapshot.productImageObjects.length,
      backupObjects: snapshot.backupObjects.length,
    },
    issues,
    healthy,
  };
}

const RecordArraySchema = z.array(z.record(z.any())).optional().default([]);

export const BackupManifestSchema = z.object({
  version: z.union([z.string(), z.number()]).optional(),
  exportedAt: z.string().optional(),
  authUsers: RecordArraySchema,
  auth_users: RecordArraySchema,
  profiles: RecordArraySchema,
  businesses: RecordArraySchema,
  userBusinesses: RecordArraySchema,
  user_businesses: RecordArraySchema,
  businessSettings: RecordArraySchema,
  business_settings: RecordArraySchema,
  businessCompliance: RecordArraySchema,
  business_compliance: RecordArraySchema,
  businessOnboarding: RecordArraySchema,
  business_onboarding: RecordArraySchema,
  warehouses: RecordArraySchema,
  subscriptions: RecordArraySchema,
  platformAdminAllowlist: RecordArraySchema,
  platform_admin_allowlist: RecordArraySchema,
  platformAdmins: RecordArraySchema,
  platform_admins: RecordArraySchema,
  affiliateApplications: RecordArraySchema,
  affiliate_applications: RecordArraySchema,
  affiliatePartners: RecordArraySchema,
  affiliate_partners: RecordArraySchema,
  affiliateReferrals: RecordArraySchema,
  affiliate_referrals: RecordArraySchema,
  affiliateCommissions: RecordArraySchema,
  affiliate_commissions: RecordArraySchema,
  affiliatePayouts: RecordArraySchema,
  affiliate_payouts: RecordArraySchema,
  products: RecordArraySchema,
  expenses: RecordArraySchema,
});

export type NormalizedBackupManifest = {
  authUsers: Record<string, any>[];
  profiles: Record<string, any>[];
  businesses: Record<string, any>[];
  userBusinesses: Record<string, any>[];
  businessSettings: Record<string, any>[];
  businessCompliance: Record<string, any>[];
  businessOnboarding: Record<string, any>[];
  warehouses: Record<string, any>[];
  subscriptions: Record<string, any>[];
  platformAdminAllowlist: Record<string, any>[];
  platformAdmins: Record<string, any>[];
  affiliateApplications: Record<string, any>[];
  affiliatePartners: Record<string, any>[];
  affiliateReferrals: Record<string, any>[];
  affiliateCommissions: Record<string, any>[];
  affiliatePayouts: Record<string, any>[];
  products: Record<string, any>[];
  expenses: Record<string, any>[];
};

function parseCsvRows(text: string): Record<string, string>[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = parseLine(lines[0]).map((h) => h.toLowerCase());
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = parseLine(lines[i]);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) row[h] = vals[idx] ?? "";
    });
    rows.push(row);
  }
  return rows;
}

export function emptyManifest(): NormalizedBackupManifest {
  return {
    authUsers: [],
    profiles: [],
    businesses: [],
    userBusinesses: [],
    businessSettings: [],
    businessCompliance: [],
    businessOnboarding: [],
    warehouses: [],
    subscriptions: [],
    platformAdminAllowlist: [],
    platformAdmins: [],
    affiliateApplications: [],
    affiliatePartners: [],
    affiliateReferrals: [],
    affiliateCommissions: [],
    affiliatePayouts: [],
    products: [],
    expenses: [],
  };
}

/**
 * Parses a JSON or CSV backup payload from Storage into a normalized multi-domain manifest.
 */
export function parseBackupManifest(rawText: string, fileName: string): NormalizedBackupManifest {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".csv")) {
    const csvRows = parseCsvRows(rawText);
    const base = emptyManifest();
    if (!csvRows.length) return base;
    const cols = new Set(Object.keys(csvRows[0]));
    if (cols.has("business_id") && cols.has("role") && cols.has("user_id")) {
      base.userBusinesses = csvRows;
    } else if (cols.has("email") && (cols.has("full_name") || cols.has("avatar_url"))) {
      base.profiles = csvRows;
    } else if (
      cols.has("name") &&
      (cols.has("currency") || cols.has("timezone") || cols.has("slug"))
    ) {
      base.businesses = csvRows;
    } else if (cols.has("referral_code") && cols.has("display_name")) {
      base.affiliatePartners = csvRows;
    } else if (cols.has("selling_price") || cols.has("sku") || cols.has("barcode")) {
      base.products = csvRows;
    }
    return base;
  }

  const parsedJson = JSON.parse(rawText);
  const parsed = BackupManifestSchema.parse(parsedJson);
  return {
    authUsers: [...parsed.authUsers, ...parsed.auth_users],
    profiles: parsed.profiles,
    businesses: parsed.businesses,
    userBusinesses: [...parsed.userBusinesses, ...parsed.user_businesses],
    businessSettings: [...parsed.businessSettings, ...parsed.business_settings],
    businessCompliance: [...parsed.businessCompliance, ...parsed.business_compliance],
    businessOnboarding: [...parsed.businessOnboarding, ...parsed.business_onboarding],
    warehouses: parsed.warehouses,
    subscriptions: parsed.subscriptions,
    platformAdminAllowlist: [...parsed.platformAdminAllowlist, ...parsed.platform_admin_allowlist],
    platformAdmins: [...parsed.platformAdmins, ...parsed.platform_admins],
    affiliateApplications: [...parsed.affiliateApplications, ...parsed.affiliate_applications],
    affiliatePartners: [...parsed.affiliatePartners, ...parsed.affiliate_partners],
    affiliateReferrals: [...parsed.affiliateReferrals, ...parsed.affiliate_referrals],
    affiliateCommissions: [...parsed.affiliateCommissions, ...parsed.affiliate_commissions],
    affiliatePayouts: [...parsed.affiliatePayouts, ...parsed.affiliate_payouts],
    products: parsed.products,
    expenses: parsed.expenses,
  };
}

export function mergeManifests(manifests: NormalizedBackupManifest[]): NormalizedBackupManifest {
  const merged = emptyManifest();
  for (const m of manifests) {
    merged.authUsers.push(...m.authUsers);
    merged.profiles.push(...m.profiles);
    merged.businesses.push(...m.businesses);
    merged.userBusinesses.push(...m.userBusinesses);
    merged.businessSettings.push(...m.businessSettings);
    merged.businessCompliance.push(...m.businessCompliance);
    merged.businessOnboarding.push(...m.businessOnboarding);
    merged.warehouses.push(...m.warehouses);
    merged.subscriptions.push(...m.subscriptions);
    merged.platformAdminAllowlist.push(...m.platformAdminAllowlist);
    merged.platformAdmins.push(...m.platformAdmins);
    merged.affiliateApplications.push(...m.affiliateApplications);
    merged.affiliatePartners.push(...m.affiliatePartners);
    merged.affiliateReferrals.push(...m.affiliateReferrals);
    merged.affiliateCommissions.push(...m.affiliateCommissions);
    merged.affiliatePayouts.push(...m.affiliatePayouts);
    merged.products.push(...m.products);
    merged.expenses.push(...m.expenses);
  }
  return merged;
}

export type BackupMergePlan = {
  userIdMap: Record<string, string>;
  businessIdMap: Record<string, string>;
  authUsersToCreate: {
    backupId: string | null;
    email: string;
    fullName: string | null;
    avatarUrl: string | null;
  }[];
  profilesToUpsert: Record<string, any>[];
  businessesToInsert: Record<string, any>[];
  businessesToPatch: Record<string, any>[];
  membershipsToInsert: Record<string, any>[];
  settingsToInsert: Record<string, any>[];
  complianceToInsert: Record<string, any>[];
  onboardingToInsert: Record<string, any>[];
  warehousesToInsert: Record<string, any>[];
  subscriptionsToInsert: Record<string, any>[];
  allowlistToInsert: Record<string, any>[];
  platformAdminsToInsert: Record<string, any>[];
  affiliateApplicationsToInsert: Record<string, any>[];
  affiliatePartnersToInsert: Record<string, any>[];
  affiliateReferralsToInsert: Record<string, any>[];
  affiliateCommissionsToInsert: Record<string, any>[];
  affiliatePayoutsToInsert: Record<string, any>[];
  productsToInsert: Record<string, any>[];
  expensesToInsert: Record<string, any>[];
  conflicts: string[];
};

export type PlanBackupMergeOptions = {
  /**
   * When true, excludes old auth.users, profiles, platform_admin_allowlist entries,
   * and any user-FK rows whose user ID does not already exist in the target project.
   */
  skipUsers?: boolean;
};

/**
 * Computes a non-destructive merge plan matching IDs first, then normalized emails / slugs.
 * Never overwrites existing live values; only backfills missing rows and null optional fields.
 */
export function planBackupMerge(
  live: BackendSnapshot,
  manifest: NormalizedBackupManifest,
  options?: PlanBackupMergeOptions,
): BackupMergePlan {
  const skipUsers = Boolean(options?.skipUsers);
  const userIdMap: Record<string, string> = {};
  const businessIdMap: Record<string, string> = {};
  const conflicts: string[] = [];

  const liveAuthById = new Map(live.authUsers.map((u) => [u.id, u]));
  const liveAuthByEmail = new Map(
    live.authUsers.filter((u) => normEmail(u.email)).map((u) => [normEmail(u.email), u]),
  );
  const liveProfileById = new Map(live.profiles.map((p) => [String(p.id), p]));
  const liveProfileByEmail = new Map(
    live.profiles.filter((p) => normEmail(p.email)).map((p) => [normEmail(p.email), p]),
  );

  // Map backup user IDs to live Auth/Profile IDs
  const authUsersToCreate: BackupMergePlan["authUsersToCreate"] = [];
  const queuedCreateEmails = new Set<string>();

  for (const row of [...manifest.authUsers, ...manifest.profiles]) {
    const rawId = typeof row.id === "string" && row.id.trim() ? row.id.trim() : null;
    const email = normEmail(row.email);

    if (skipUsers) {
      // Strictly exclude old users: never create or remap old accounts by email.
      if (rawId && liveAuthById.has(rawId)) {
        userIdMap[rawId] = rawId;
      }
      continue;
    }

    const liveAuth =
      (rawId && liveAuthById.get(rawId)) || (email && liveAuthByEmail.get(email)) || null;
    const liveProf =
      (rawId && liveProfileById.get(rawId)) || (email && liveProfileByEmail.get(email)) || null;

    if (liveAuth) {
      if (rawId && rawId !== liveAuth.id) {
        userIdMap[rawId] = liveAuth.id;
        conflicts.push(`user:${rawId}: matched a live account by email (remapped from ${rawId})`);
      } else if (rawId) {
        userIdMap[rawId] = rawId;
      }
    } else if (email && !queuedCreateEmails.has(email)) {
      queuedCreateEmails.add(email);
      const meta = (row.user_metadata ?? {}) as Record<string, any>;
      authUsersToCreate.push({
        backupId: rawId,
        email,
        fullName: (row.full_name ?? meta.full_name ?? null) as string | null,
        avatarUrl: (row.avatar_url ?? meta.avatar_url ?? null) as string | null,
      });
      if (rawId) userIdMap[rawId] = rawId;
    } else if (rawId && liveProf) {
      userIdMap[rawId] = String(liveProf.id);
    } else if (rawId) {
      userIdMap[rawId] = rawId;
    }
  }

  const resolveUserId = (rawId: unknown): string | null => {
    if (typeof rawId !== "string" || !rawId.trim()) return null;
    const id = rawId.trim();
    if (skipUsers) {
      return userIdMap[id] ?? (liveAuthById.has(id) ? id : null);
    }
    return userIdMap[id] ?? id;
  };

  // Profiles to upsert (backfill missing or null fields)
  const profilesToUpsert: Record<string, any>[] = [];
  const seenProfileIds = new Set<string>();
  if (!skipUsers) {
    for (const p of manifest.profiles) {
      const uid = resolveUserId(p.id);
      if (!uid || seenProfileIds.has(uid)) continue;
      seenProfileIds.add(uid);
      const liveProf = liveProfileById.get(uid);
      if (!liveProf) {
        profilesToUpsert.push({
          id: uid,
          email: p.email ?? null,
          full_name: p.full_name ?? null,
          avatar_url: p.avatar_url ?? null,
        });
      } else {
        const patch: Record<string, any> = {};
        if (!liveProf.email && p.email) patch.email = p.email;
        if (!liveProf.full_name && p.full_name) patch.full_name = p.full_name;
        if (!liveProf.avatar_url && p.avatar_url) patch.avatar_url = p.avatar_url;
        if (Object.keys(patch).length > 0) {
          profilesToUpsert.push({ id: uid, ...patch });
        }
      }
    }
    // Ensure live Auth users lacking profiles also get backfilled
    for (const u of live.authUsers) {
      if (!liveProfileById.has(u.id) && !seenProfileIds.has(u.id)) {
        seenProfileIds.add(u.id);
        profilesToUpsert.push({
          id: u.id,
          email: u.email ?? null,
          full_name: (u.user_metadata?.full_name as string | undefined) ?? null,
          avatar_url: (u.user_metadata?.avatar_url as string | undefined) ?? null,
        });
      }
    }
  } else if (manifest.authUsers.length > 0 || manifest.profiles.length > 0) {
    conflicts.push(
      `skipUsers: skipped ${manifest.authUsers.length} backup auth user(s) and ${manifest.profiles.length} backup profile(s)`,
    );
  }

  // Businesses matching (ID -> slug -> name+created_by)
  const liveBizById = new Map(live.businesses.map((b) => [String(b.id), b]));
  const liveBizBySlug = new Map(
    live.businesses.filter((b) => normText(b.slug)).map((b) => [normText(b.slug), b]),
  );
  const liveBizByNameOwner = new Map(
    live.businesses.map((b) => [`${normText(b.name)}::${String(b.created_by)}`, b]),
  );

  const businessesToInsert: Record<string, any>[] = [];
  const businessesToPatch: Record<string, any>[] = [];
  const seenInsertBizIds = new Set<string>();

  for (const b of manifest.businesses) {
    const rawId = typeof b.id === "string" && b.id.trim() ? b.id.trim() : null;
    const mappedOwner = resolveUserId(b.created_by);
    const slug = normText(b.slug);
    const nameKey = mappedOwner ? `${normText(b.name)}::${mappedOwner}` : "";

    const existing =
      (rawId && liveBizById.get(rawId)) ||
      (slug && liveBizBySlug.get(slug)) ||
      (nameKey && liveBizByNameOwner.get(nameKey)) ||
      null;

    if (existing) {
      const liveId = String(existing.id);
      if (rawId) businessIdMap[rawId] = liveId;
      if (existing.name !== b.name && b.name) {
        conflicts.push(
          `business:${liveId}: name differs (live="${existing.name}", backup="${b.name}") — keeping live`,
        );
      }
      const patch: Record<string, any> = {};
      for (const col of [
        "slug",
        "logo_url",
        "address",
        "phone",
        "email",
        "invoice_terms",
        "country",
        "industry",
      ]) {
        if (!existing[col] && b[col]) patch[col] = b[col];
      }
      if (Object.keys(patch).length > 0) {
        businessesToPatch.push({ id: liveId, ...patch });
      }
    } else if (rawId && !seenInsertBizIds.has(rawId) && mappedOwner) {
      seenInsertBizIds.add(rawId);
      businessIdMap[rawId] = rawId;
      businessesToInsert.push({
        ...b,
        id: rawId,
        created_by: mappedOwner,
      });
    } else if (!mappedOwner) {
      conflicts.push(
        `business:${rawId ?? b.name ?? "unknown"}: skipped insert because created_by user could not be resolved`,
      );
    }
  }

  const resolveBizId = (rawId: unknown): string | null => {
    if (typeof rawId !== "string" || !rawId.trim()) return null;
    const id = rawId.trim();
    return businessIdMap[id] ?? id;
  };

  // Memberships (existing live + backup + missing owner memberships)
  const existingMembershipKeys = new Set(
    live.userBusinesses.map((m) => `${String(m.business_id)}:${String(m.user_id)}`),
  );
  const membershipsToInsert: Record<string, any>[] = [];

  for (const m of manifest.userBusinesses) {
    const bid = resolveBizId(m.business_id);
    const uid = resolveUserId(m.user_id);
    if (!bid || !uid) {
      if (skipUsers && m.user_id && !uid) {
        conflicts.push(
          `membership:${String(m.user_id)}: skipped because old user does not exist in target project`,
        );
      }
      continue;
    }
    const key = `${bid}:${uid}`;
    if (existingMembershipKeys.has(key)) continue;
    existingMembershipKeys.add(key);
    membershipsToInsert.push({
      business_id: bid,
      user_id: uid,
      role: m.role ?? "employee",
      status: m.status ?? "active",
    });
  }

  if (!skipUsers) {
    for (const b of live.businesses) {
      const key = `${String(b.id)}:${String(b.created_by)}`;
      if (liveAuthById.has(String(b.created_by)) && !existingMembershipKeys.has(key)) {
        existingMembershipKeys.add(key);
        membershipsToInsert.push({
          business_id: String(b.id),
          user_id: String(b.created_by),
          role: "owner",
          status: "active",
        });
      }
    }
  }

  // Settings / Compliance / Onboarding
  const liveSettingsBiz = new Set(live.businessSettings.map((r) => String(r.business_id)));
  const settingsToInsert: Record<string, any>[] = [];
  for (const s of manifest.businessSettings) {
    const bid = resolveBizId(s.business_id);
    if (!bid || liveSettingsBiz.has(bid)) continue;
    liveSettingsBiz.add(bid);
    settingsToInsert.push({ ...s, business_id: bid });
  }
  for (const b of [...live.businesses, ...businessesToInsert]) {
    const bid = String(b.id);
    if (!liveSettingsBiz.has(bid)) {
      liveSettingsBiz.add(bid);
      settingsToInsert.push({ business_id: bid });
    }
  }

  const liveComplianceBiz = new Set(live.businessCompliance.map((r) => String(r.business_id)));
  const complianceToInsert: Record<string, any>[] = [];
  for (const c of manifest.businessCompliance) {
    const bid = resolveBizId(c.business_id);
    if (!bid || liveComplianceBiz.has(bid)) continue;
    liveComplianceBiz.add(bid);
    complianceToInsert.push({ ...c, business_id: bid });
  }
  for (const b of [...live.businesses, ...businessesToInsert]) {
    const bid = String(b.id);
    if (!liveComplianceBiz.has(bid)) {
      liveComplianceBiz.add(bid);
      complianceToInsert.push({
        business_id: bid,
        jurisdiction: (b.country as string | undefined) || "PH",
        legal_name: (b.name as string | undefined) || null,
        base_currency: (b.currency as string | undefined) || "PHP",
        timezone: (b.timezone as string | undefined) || "Asia/Manila",
      });
    }
  }

  const liveOnboardingBiz = new Set(live.businessOnboarding.map((r) => String(r.business_id)));
  const onboardingToInsert: Record<string, any>[] = [];
  for (const o of manifest.businessOnboarding) {
    const bid = resolveBizId(o.business_id);
    if (!bid || liveOnboardingBiz.has(bid)) continue;
    liveOnboardingBiz.add(bid);
    onboardingToInsert.push({ ...o, business_id: bid });
  }
  for (const b of [...live.businesses, ...businessesToInsert]) {
    const bid = String(b.id);
    if (!liveOnboardingBiz.has(bid)) {
      liveOnboardingBiz.add(bid);
      onboardingToInsert.push({
        business_id: bid,
        completed: true,
        completed_at: new Date().toISOString(),
        current_step: 2,
      });
    }
  }

  // Warehouses
  const liveWhById = new Set(live.warehouses.map((w) => String(w.id)));
  const bizWithWarehouse = new Set(live.warehouses.map((w) => String(w.business_id)));
  const warehousesToInsert: Record<string, any>[] = [];
  for (const w of manifest.warehouses) {
    const bid = resolveBizId(w.business_id);
    const wid = typeof w.id === "string" ? w.id : null;
    if (!bid || (wid && liveWhById.has(wid))) continue;
    if (wid) liveWhById.add(wid);
    bizWithWarehouse.add(bid);
    warehousesToInsert.push({ ...w, business_id: bid });
  }
  for (const b of [...live.businesses, ...businessesToInsert]) {
    const bid = String(b.id);
    if (!bizWithWarehouse.has(bid)) {
      bizWithWarehouse.add(bid);
      warehousesToInsert.push({
        business_id: bid,
        name: String(b.name ?? "Main Shop"),
        location: (b.address as string | null) ?? null,
        type: "store",
        is_default: true,
        is_active: true,
      });
    }
  }

  // Subscriptions
  const liveSubBiz = new Set(live.subscriptions.map((s) => String(s.business_id)));
  const subscriptionsToInsert: Record<string, any>[] = [];
  const defaultPlan =
    live.subscriptionPlans.find((p) => p.slug === "all_access_1m") ??
    live.subscriptionPlans.find((p) => String(p.slug ?? "").startsWith("all_access_")) ??
    live.subscriptionPlans.find((p) => p.slug === "pro") ??
    live.subscriptionPlans.find((p) => p.slug === "free") ??
    live.subscriptionPlans[0];
  for (const s of manifest.subscriptions) {
    const bid = resolveBizId(s.business_id);
    if (!bid || liveSubBiz.has(bid)) continue;
    liveSubBiz.add(bid);
    subscriptionsToInsert.push({ ...s, business_id: bid });
  }
  if (defaultPlan?.id) {
    for (const b of [...live.businesses, ...businessesToInsert]) {
      const bid = String(b.id);
      if (!liveSubBiz.has(bid)) {
        liveSubBiz.add(bid);
        const days = Number(defaultPlan.trial_days ?? 14);
        const nowIso = new Date().toISOString();
        const endIso = new Date(Date.now() + days * 86400000).toISOString();
        subscriptionsToInsert.push({
          business_id: bid,
          plan_id: String(defaultPlan.id),
          status: "trialing",
          trial_ends_at: endIso,
          current_period_start: nowIso,
          current_period_end: endIso,
        });
      }
    }
  }

  // Platform admins & allowlist
  const liveAllowlistEmails = new Set(
    live.platformAdminAllowlist.map((a) => normEmail(a.email)).filter(Boolean),
  );
  const allowlistToInsert: Record<string, any>[] = [];
  if (!skipUsers) {
    for (const a of manifest.platformAdminAllowlist) {
      const email = normEmail(a.email);
      if (!email || liveAllowlistEmails.has(email)) continue;
      liveAllowlistEmails.add(email);
      allowlistToInsert.push({ email, note: a.note ?? "Restored from backup" });
    }
  } else if (manifest.platformAdminAllowlist.length > 0) {
    conflicts.push(
      `skipUsers: skipped ${manifest.platformAdminAllowlist.length} backup platform_admin_allowlist entry(s)`,
    );
  }

  const userEmailById = new Map<string, string>();
  for (const row of [...live.authUsers, ...live.profiles, ...profilesToUpsert]) {
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const email = normEmail(row.email);
    if (id && email && !userEmailById.has(id)) userEmailById.set(id, email);
  }
  for (const u of authUsersToCreate) {
    if (u.backupId && u.email && !userEmailById.has(u.backupId)) {
      userEmailById.set(u.backupId, normEmail(u.email));
    }
  }

  const liveAdminUsers = new Set(live.platformAdmins.map((a) => String(a.user_id)));
  const platformAdminsToInsert: Record<string, any>[] = [];
  if (!skipUsers) {
    for (const a of manifest.platformAdmins) {
      const uid = resolveUserId(a.user_id);
      if (!uid || liveAdminUsers.has(uid)) continue;
      const email = userEmailById.get(uid) ?? "";
      if (!email || !liveAllowlistEmails.has(email)) {
        conflicts.push(
          `platform_admin:${uid}: skipped restore because email "${email || "unknown"}" is not on platform_admin_allowlist`,
        );
        continue;
      }
      liveAdminUsers.add(uid);
      platformAdminsToInsert.push({
        user_id: uid,
        role: a.role === "superadmin" ? "superadmin" : "admin",
        status: a.status === "suspended" ? "suspended" : "active",
      });
    }
  } else if (manifest.platformAdmins.length > 0) {
    conflicts.push(
      `skipUsers: skipped ${manifest.platformAdmins.length} backup platform_admins row(s)`,
    );
  }

  // Affiliates
  const liveAppIds = new Set(live.affiliateApplications.map((a) => String(a.id)));
  const liveAppUsers = new Set(live.affiliateApplications.map((a) => String(a.user_id)));
  const affiliateApplicationsToInsert: Record<string, any>[] = [];
  for (const app of manifest.affiliateApplications) {
    const uid = resolveUserId(app.user_id);
    const aid = typeof app.id === "string" ? app.id : null;
    if (!uid || (aid && liveAppIds.has(aid)) || liveAppUsers.has(uid)) continue;
    if (aid) liveAppIds.add(aid);
    liveAppUsers.add(uid);
    affiliateApplicationsToInsert.push({
      ...app,
      user_id: uid,
      reviewed_by: app.reviewed_by ? resolveUserId(app.reviewed_by) : null,
    });
  }

  const livePartnerIds = new Set(live.affiliatePartners.map((p) => String(p.id)));
  const livePartnerUsers = new Set(live.affiliatePartners.map((p) => String(p.user_id)));
  const affiliatePartnersToInsert: Record<string, any>[] = [];
  for (const p of manifest.affiliatePartners) {
    const uid = resolveUserId(p.user_id);
    const pid = typeof p.id === "string" ? p.id : null;
    if (!uid || (pid && livePartnerIds.has(pid)) || livePartnerUsers.has(uid)) continue;
    if (pid) livePartnerIds.add(pid);
    livePartnerUsers.add(uid);
    affiliatePartnersToInsert.push({ ...p, user_id: uid });
  }
  for (const app of [...live.affiliateApplications, ...affiliateApplicationsToInsert]) {
    const uid = resolveUserId(app.user_id);
    if (app.status === "approved" && uid && !livePartnerUsers.has(uid)) {
      livePartnerUsers.add(uid);
      const prefix = String(app.full_name ?? "PARTNER")
        .toUpperCase()
        .replace(/[^A-Z]/g, "")
        .slice(0, 6);
      const suffix = uid.replace(/-/g, "").slice(0, 6).toUpperCase();
      const baseSlug = String(app.full_name ?? "partner")
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 22);
      const slug = `${baseSlug || "partner"}-${suffix.toLowerCase()}`.slice(0, 30);
      affiliatePartnersToInsert.push({
        user_id: uid,
        application_id: app.id ?? null,
        display_name: String(app.full_name ?? app.email ?? "Partner"),
        email: String(app.email ?? ""),
        company: app.company ?? null,
        website: app.website ?? null,
        referral_code: `${prefix || "PARTNER"}${suffix}`,
        referral_slug: slug,
        status: "active",
      });
    }
  }

  const liveRefIds = new Set(live.affiliateReferrals.map((r) => String(r.id)));
  const affiliateReferralsToInsert: Record<string, any>[] = [];
  for (const r of manifest.affiliateReferrals) {
    const rid = typeof r.id === "string" ? r.id : null;
    if (rid && liveRefIds.has(rid)) continue;
    if (rid) liveRefIds.add(rid);
    affiliateReferralsToInsert.push({
      ...r,
      user_id: r.user_id ? resolveUserId(r.user_id) : null,
      business_id: r.business_id ? resolveBizId(r.business_id) : null,
    });
  }

  const liveCommIds = new Set(live.affiliateCommissions.map((c) => String(c.id)));
  const affiliateCommissionsToInsert: Record<string, any>[] = [];
  for (const c of manifest.affiliateCommissions) {
    const cid = typeof c.id === "string" ? c.id : null;
    if (cid && liveCommIds.has(cid)) continue;
    if (cid) liveCommIds.add(cid);
    affiliateCommissionsToInsert.push({
      ...c,
      business_id: c.business_id ? resolveBizId(c.business_id) : null,
    });
  }

  const livePayoutIds = new Set(live.affiliatePayouts.map((p) => String(p.id)));
  const affiliatePayoutsToInsert: Record<string, any>[] = [];
  for (const p of manifest.affiliatePayouts) {
    const pid = typeof p.id === "string" ? p.id : null;
    if (pid && livePayoutIds.has(pid)) continue;
    if (pid) livePayoutIds.add(pid);
    affiliatePayoutsToInsert.push(p);
  }

  // Products & Expenses (preserving Storage image/attachment paths)
  const liveProductIds = new Set(live.products.map((p) => String(p.id)));
  const productsToInsert: Record<string, any>[] = [];
  for (const p of manifest.products) {
    const bid = resolveBizId(p.business_id);
    const pid = typeof p.id === "string" ? p.id : null;
    if (!bid || (pid && liveProductIds.has(pid))) continue;
    if (pid) liveProductIds.add(pid);
    productsToInsert.push({ ...p, business_id: bid });
  }

  const liveExpenseIds = new Set(live.expenses.map((e) => String(e.id)));
  const expensesToInsert: Record<string, any>[] = [];
  for (const e of manifest.expenses) {
    const bid = resolveBizId(e.business_id);
    const eid = typeof e.id === "string" ? e.id : null;
    if (!bid || (eid && liveExpenseIds.has(eid))) continue;
    if (eid) liveExpenseIds.add(eid);
    expensesToInsert.push({
      ...e,
      business_id: bid,
      created_by: e.created_by ? resolveUserId(e.created_by) : null,
    });
  }

  // Restore or normalize missing/legacy business logos from Storage `product-images/{businessId}/...`
  const storageObjSet = new Set(live.productImageObjects);
  const claimedByBiz = new Map<string, Set<string>>();
  const addClaimed = (bizId: unknown, rawPath: unknown) => {
    if (typeof bizId !== "string" || !bizId || typeof rawPath !== "string" || !rawPath.trim()) {
      return;
    }
    let set = claimedByBiz.get(bizId);
    if (!set) {
      set = new Set<string>();
      claimedByBiz.set(bizId, set);
    }
    const norm = extractBucketObjectPath(rawPath) ?? rawPath.trim();
    set.add(norm);
  };

  for (const p of [...live.products, ...productsToInsert]) {
    addClaimed(p.business_id, p.image_url);
    if (Array.isArray(p.image_urls)) {
      for (const u of p.image_urls) addClaimed(p.business_id, u);
    }
  }
  for (const e of [...live.expenses, ...expensesToInsert]) {
    addClaimed(e.business_id, e.attachment_url);
  }

  const patchByBizId = new Map<string, Record<string, any>>(
    businessesToPatch.map((patch) => [String(patch.id), patch]),
  );

  for (const b of live.businesses) {
    const bid = String(b.id);
    const existingPatch = patchByBizId.get(bid);
    const currentLogo =
      typeof existingPatch?.logo_url === "string"
        ? existingPatch.logo_url
        : typeof b.logo_url === "string"
          ? b.logo_url.trim()
          : "";

    const normalizedCurrent = extractBucketObjectPath(currentLogo);
    if (
      normalizedCurrent &&
      currentLogo !== normalizedCurrent &&
      storageObjSet.has(normalizedCurrent)
    ) {
      if (existingPatch) {
        existingPatch.logo_url = normalizedCurrent;
      } else {
        const patch = { id: bid, logo_url: normalizedCurrent };
        businessesToPatch.push(patch);
        patchByBizId.set(bid, patch);
      }
      continue;
    }

    if (!currentLogo && live.productImageObjects.length > 0) {
      const candidate = pickBusinessLogoCandidate({
        businessId: bid,
        objectPaths: live.productImageObjects,
        excludedPaths: claimedByBiz.get(bid),
      });
      if (candidate) {
        if (existingPatch) {
          existingPatch.logo_url = candidate;
        } else {
          const patch = { id: bid, logo_url: candidate };
          businessesToPatch.push(patch);
          patchByBizId.set(bid, patch);
        }
      }
    }
  }

  return {
    userIdMap,
    businessIdMap,
    authUsersToCreate,
    profilesToUpsert,
    businessesToInsert,
    businessesToPatch,
    membershipsToInsert,
    settingsToInsert,
    complianceToInsert,
    onboardingToInsert,
    warehousesToInsert,
    subscriptionsToInsert,
    allowlistToInsert,
    platformAdminsToInsert,
    affiliateApplicationsToInsert,
    affiliatePartnersToInsert,
    affiliateReferralsToInsert,
    affiliateCommissionsToInsert,
    affiliatePayoutsToInsert,
    productsToInsert,
    expensesToInsert,
    conflicts,
  };
}
