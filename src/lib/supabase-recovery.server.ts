/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  classifySupabaseServiceRoleKey,
  readServerSupabaseEnv,
  type SupabaseServiceRoleKeyKind,
} from "@/lib/env";
import { isMissingSchemaTableError } from "@/lib/schema-cache-fallback";
import {
  auditBackendState,
  BACKUPS_BUCKET,
  emptyManifest,
  inspectSupabaseEnv,
  mergeManifests,
  parseBackupManifest,
  planBackupMerge,
  PRODUCT_IMAGES_BUCKET,
  validateStorageObjectPath,
  type AuthUserRecord,
  type BackendSnapshot,
  type BackupMergePlan,
  type NormalizedBackupManifest,
  type SupabaseEnvReport,
  type SyncAuditReport,
} from "@/lib/supabase-sync";

export type AdminSupabaseProbeStatus =
  "ok" | "invalid_key" | "unreachable" | "unconfigured" | "not_probed";

export type AdminSupabaseDiagnostic = {
  configured: boolean;
  urlConfigured: boolean;
  publishableKeyConfigured: boolean;
  serviceRoleKeyConfigured: boolean;
  missingKeys: string[];
  keyKind: SupabaseServiceRoleKeyKind;
  adminProbeStatus: AdminSupabaseProbeStatus;
  message: string;
};

const ADMIN_PROBE_CACHE_TTL_MS = 30_000;
let _probeCache:
  | {
      fingerprint: string;
      expiresAt: number;
      result: AdminSupabaseDiagnostic;
    }
  | undefined;

export function isSupabaseKeyOrAuthError(error: unknown): boolean {
  const errObj = error as { status?: unknown; code?: unknown; message?: unknown } | null;
  const status = typeof errObj?.status === "number" ? errObj.status : null;
  if (status === 401 || status === 403) return true;
  const message =
    error instanceof Error
      ? error.message
      : typeof errObj?.message === "string"
        ? errObj.message
        : "";
  return /invalid api key|invalid jwt|jwt malformed|bad jwt|unauthorized|signature|no suitable key|forbidden|permission denied|service role key/i.test(
    message,
  );
}

function isNetworkError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof (error as { message?: unknown } | null)?.message === "string"
        ? String((error as { message?: unknown }).message)
        : "";
  return /fetch failed|network|timeout|timed out|enotfound|econnrefused|econnreset|socket/i.test(
    message,
  );
}

function buildBaseAdminDiagnostic(): {
  url: string | null;
  serviceRoleKey: string | null;
  diagnostic: AdminSupabaseDiagnostic;
} {
  const { url, publishableKey, serviceRoleKey } = readServerSupabaseEnv();
  const keyKind = classifySupabaseServiceRoleKey(serviceRoleKey);
  const missingKeys: string[] = [];
  if (!url) missingKeys.push("SUPABASE_URL");
  if (!publishableKey) missingKeys.push("SUPABASE_PUBLISHABLE_KEY");
  if (!serviceRoleKey) missingKeys.push("SUPABASE_SERVICE_ROLE_KEY");

  const urlConfigured = Boolean(url);
  const publishableKeyConfigured = Boolean(publishableKey);
  const serviceRoleKeyConfigured = Boolean(serviceRoleKey);

  if (missingKeys.length > 0) {
    return {
      url,
      serviceRoleKey,
      diagnostic: {
        configured: false,
        urlConfigured,
        publishableKeyConfigured,
        serviceRoleKeyConfigured,
        missingKeys,
        keyKind,
        adminProbeStatus: "unconfigured",
        message: `Missing required server secret(s): ${missingKeys.join(", ")}. Set them in Settings > Secrets.`,
      },
    };
  }

  if (keyKind === "publishable_mistake") {
    return {
      url,
      serviceRoleKey,
      diagnostic: {
        configured: false,
        urlConfigured,
        publishableKeyConfigured,
        serviceRoleKeyConfigured,
        missingKeys: [],
        keyKind,
        adminProbeStatus: "invalid_key",
        message:
          "SUPABASE_SERVICE_ROLE_KEY looks like a publishable or anon key. Replace it in Settings > Secrets with the Supabase service role / secret key.",
      },
    };
  }

  return {
    url,
    serviceRoleKey,
    diagnostic: {
      configured: true,
      urlConfigured,
      publishableKeyConfigured,
      serviceRoleKeyConfigured,
      missingKeys: [],
      keyKind,
      adminProbeStatus: "not_probed",
      message: "Supabase server configuration is present.",
    },
  };
}

/**
 * Evaluates server Supabase configuration and optionally verifies the service role key
 * against the configured Supabase project. Never returns secret values or raw traces.
 */
export async function inspectAdminSupabaseHealth(options?: {
  probe?: boolean;
  forceRefresh?: boolean;
}): Promise<AdminSupabaseDiagnostic> {
  const { url, serviceRoleKey, diagnostic } = buildBaseAdminDiagnostic();
  if (!diagnostic.configured || !options?.probe) {
    return diagnostic;
  }

  const fingerprint = `${url ?? ""}\0${serviceRoleKey ?? ""}`;
  const now = Date.now();
  if (
    !options.forceRefresh &&
    _probeCache &&
    _probeCache.fingerprint === fingerprint &&
    _probeCache.expiresAt > now
  ) {
    return _probeCache.result;
  }

  let result: AdminSupabaseDiagnostic;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any)
      .from("platform_admins")
      .select("user_id", { head: true, count: "exact" });

    if (!error) {
      result = {
        ...diagnostic,
        adminProbeStatus: "ok",
        message: "Supabase admin connection verified.",
      };
    } else if (isMissingSchemaTableError(error, "platform_admins")) {
      result = {
        ...diagnostic,
        adminProbeStatus: "ok",
        message:
          "Supabase admin key connected, but the platform_admins table is not provisioned yet.",
      };
    } else if (isSupabaseKeyOrAuthError(error)) {
      result = {
        ...diagnostic,
        adminProbeStatus: "invalid_key",
        message:
          "Supabase rejected the configured SUPABASE_SERVICE_ROLE_KEY. Verify the latest service role / secret key in Settings > Secrets.",
      };
    } else if (isNetworkError(error)) {
      result = {
        ...diagnostic,
        adminProbeStatus: "unreachable",
        message: "Could not reach Supabase from the server. Check SUPABASE_URL and try again.",
      };
    } else {
      result = {
        ...diagnostic,
        adminProbeStatus: "unreachable",
        message:
          "Could not verify the Supabase admin connection. Confirm your server keys in Settings > Secrets and retry.",
      };
    }
  } catch (err) {
    if (isSupabaseKeyOrAuthError(err)) {
      result = {
        ...diagnostic,
        adminProbeStatus: "invalid_key",
        message:
          "Supabase rejected the configured SUPABASE_SERVICE_ROLE_KEY. Verify the latest service role / secret key in Settings > Secrets.",
      };
    } else {
      result = {
        ...diagnostic,
        adminProbeStatus: "unreachable",
        message: "Could not reach Supabase from the server. Check SUPABASE_URL and try again.",
      };
    }
  }

  _probeCache = {
    fingerprint,
    expiresAt: now + ADMIN_PROBE_CACHE_TTL_MS,
    result,
  };
  return result;
}

export function clearAdminSupabaseHealthCache(): void {
  _probeCache = undefined;
}

export function assertSupabaseAdminReady(): SupabaseEnvReport {
  const report = inspectSupabaseEnv(typeof process !== "undefined" ? process.env : {});
  const { url, serviceRoleKey } = readServerSupabaseEnv();
  const keyKind = classifySupabaseServiceRoleKey(serviceRoleKey);
  if (!url || !serviceRoleKey) {
    const missing = [
      ...(!url ? ["SUPABASE_URL"] : []),
      ...(!serviceRoleKey ? ["SUPABASE_SERVICE_ROLE_KEY"] : []),
    ];
    throw new Error(
      `Supabase admin connection is not configured (${missing.join(", ")} missing or placeholder). Set them in Settings > Secrets.`,
    );
  }
  if (keyKind === "publishable_mistake") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY appears to be a publishable or anon key. Replace it in Settings > Secrets with the Supabase service role / secret key.",
    );
  }
  return report;
}

async function getAdminClient() {
  assertSupabaseAdminReady();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

async function listAllAuthUsers(admin: any): Promise<AuthUserRecord[]> {
  const users: AuthUserRecord[] = [];
  let page = 1;
  const perPage = 1000;
  for (let i = 0; i < 50; i++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`auth.admin.listUsers failed: ${error.message}`);
    const batch = (data?.users ?? []) as AuthUserRecord[];
    users.push(...batch);
    if (batch.length < perPage) break;
    page += 1;
  }
  return users;
}

async function fetchTableAll(admin: any, table: string): Promise<Record<string, any>[]> {
  const rows: Record<string, any>[] = [];
  const pageSize = 1000;
  for (let offset = 0; offset < 50000; offset += pageSize) {
    const { data, error } = await admin
      .from(table)
      .select("*")
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(`Failed querying ${table}: ${error.message}`);
    const chunk = (data ?? []) as Record<string, any>[];
    rows.push(...chunk);
    if (chunk.length < pageSize) break;
  }
  return rows;
}

async function listBucketObjects(admin: any, bucket: string, maxObjects = 5000): Promise<string[]> {
  const found: string[] = [];
  const queue: string[] = [""];

  while (queue.length > 0 && found.length < maxObjects) {
    const prefix = queue.shift()!;
    let offset = 0;
    for (let page = 0; page < 20; page++) {
      const { data, error } = await admin.storage.from(bucket).list(prefix, {
        limit: 100,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error) {
        if (/not found/i.test(error.message)) return found;
        throw new Error(`Failed listing storage bucket "${bucket}": ${error.message}`);
      }
      const entries = (data ?? []) as Array<{ id: string | null; name: string }>;
      for (const entry of entries) {
        if (!entry.name || entry.name === ".emptyFolderPlaceholder") continue;
        const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        const safe = validateStorageObjectPath(fullPath);
        if (!safe) continue;
        // Supabase Storage returns id: null for folder prefixes
        if (entry.id == null) {
          queue.push(safe);
        } else {
          found.push(safe);
          if (found.length >= maxObjects) break;
        }
      }
      if (entries.length < 100 || found.length >= maxObjects) break;
      offset += 100;
    }
  }
  return found;
}

export async function collectBackendSnapshot(admin: any): Promise<BackendSnapshot> {
  const [
    authUsers,
    profiles,
    businesses,
    userBusinesses,
    businessSettings,
    businessCompliance,
    businessOnboarding,
    warehouses,
    subscriptions,
    subscriptionPlans,
    platformAdminAllowlist,
    platformAdmins,
    affiliateApplications,
    affiliatePartners,
    affiliateReferrals,
    affiliateCommissions,
    affiliatePayouts,
    products,
    expenses,
    bucketsRes,
  ] = await Promise.all([
    listAllAuthUsers(admin),
    fetchTableAll(admin, "profiles"),
    fetchTableAll(admin, "businesses"),
    fetchTableAll(admin, "user_businesses"),
    fetchTableAll(admin, "business_settings"),
    fetchTableAll(admin, "business_compliance"),
    fetchTableAll(admin, "business_onboarding"),
    fetchTableAll(admin, "warehouses"),
    fetchTableAll(admin, "subscriptions"),
    fetchTableAll(admin, "subscription_plans"),
    fetchTableAll(admin, "platform_admin_allowlist"),
    fetchTableAll(admin, "platform_admins"),
    fetchTableAll(admin, "affiliate_applications"),
    fetchTableAll(admin, "affiliate_partners"),
    fetchTableAll(admin, "affiliate_referrals"),
    fetchTableAll(admin, "affiliate_commissions"),
    fetchTableAll(admin, "affiliate_payouts"),
    fetchTableAll(admin, "products"),
    fetchTableAll(admin, "expenses"),
    admin.storage.listBuckets(),
  ]);

  if (bucketsRes.error) {
    throw new Error(`storage.listBuckets failed: ${bucketsRes.error.message}`);
  }
  const storageBuckets = (
    (bucketsRes.data ?? []) as Array<{ id: string; name: string; public?: boolean }>
  ).map((b) => ({ id: b.id, name: b.name, public: b.public }));
  const bucketSet = new Set(storageBuckets.map((b) => b.id));

  const [productImageObjects, backupObjects] = await Promise.all([
    bucketSet.has(PRODUCT_IMAGES_BUCKET)
      ? listBucketObjects(admin, PRODUCT_IMAGES_BUCKET)
      : Promise.resolve([]),
    bucketSet.has(BACKUPS_BUCKET) ? listBucketObjects(admin, BACKUPS_BUCKET) : Promise.resolve([]),
  ]);

  return {
    authUsers,
    profiles,
    businesses,
    userBusinesses,
    businessSettings,
    businessCompliance,
    businessOnboarding,
    warehouses,
    subscriptions,
    subscriptionPlans,
    platformAdminAllowlist,
    platformAdmins,
    affiliateApplications,
    affiliatePartners,
    affiliateReferrals,
    affiliateCommissions,
    affiliatePayouts,
    products,
    expenses,
    storageBuckets,
    productImageObjects,
    backupObjects,
  };
}

async function loadBackupsFromStorage(
  admin: any,
  bucket: string,
  objectPaths: string[],
  specificFile?: string,
): Promise<{ filesLoaded: string[]; manifest: NormalizedBackupManifest; warnings: string[] }> {
  const candidates = specificFile
    ? [validateStorageObjectPath(specificFile)].filter((x): x is string => Boolean(x))
    : objectPaths.filter((p) => /\.(json|csv)$/i.test(p));

  if (specificFile && candidates.length === 0) {
    throw new Error(`Invalid backup object path: ${specificFile}`);
  }

  const parsed: NormalizedBackupManifest[] = [];
  const filesLoaded: string[] = [];
  const warnings: string[] = [];

  for (const objPath of candidates) {
    const { data, error } = await admin.storage.from(bucket).download(objPath);
    if (error || !data) {
      warnings.push(
        `Could not download ${bucket}/${objPath}: ${error?.message ?? "empty payload"}`,
      );
      continue;
    }
    const text = await data.text();
    try {
      parsed.push(parseBackupManifest(text, objPath));
      filesLoaded.push(`${bucket}/${objPath}`);
    } catch (err) {
      warnings.push(
        `Skipped ${bucket}/${objPath}: ${err instanceof Error ? err.message : "invalid backup format"}`,
      );
    }
  }

  return {
    filesLoaded,
    manifest: parsed.length ? mergeManifests(parsed) : emptyManifest(),
    warnings,
  };
}

async function insertMissingRows(
  admin: any,
  table: string,
  rows: Record<string, any>[],
  onConflict?: string,
): Promise<number> {
  if (!rows.length) return 0;
  let written = 0;
  const chunkSize = 100;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const query = onConflict
      ? admin.from(table).upsert(chunk, { onConflict, ignoreDuplicates: false })
      : admin.from(table).insert(chunk);
    const { error } = await query;
    if (error) throw new Error(`Restore write failed on ${table}: ${error.message}`);
    written += chunk.length;
  }
  return written;
}

export type SyncAndRestoreResult = {
  mode: "dry-run" | "apply";
  env: SupabaseEnvReport;
  auditBefore: SyncAuditReport;
  auditAfter?: SyncAuditReport;
  backupFilesLoaded: string[];
  warnings: string[];
  plan: BackupMergePlan;
  applied: {
    bucketsCreated: string[];
    authUsersCreated: number;
    profilesUpserted: number;
    businessesCreated: number;
    businessesPatched: number;
    membershipsCreated: number;
    settingsCreated: number;
    complianceCreated: number;
    onboardingCreated: number;
    warehousesCreated: number;
    subscriptionsCreated: number;
    allowlistAdded: number;
    platformAdminsCreated: number;
    affiliateApplicationsCreated: number;
    affiliatePartnersCreated: number;
    affiliateReferralsCreated: number;
    affiliateCommissionsCreated: number;
    affiliatePayoutsCreated: number;
    productsCreated: number;
    expensesCreated: number;
  };
};

export async function runSupabaseSyncAndRestore(options: {
  apply: boolean;
  backupBucket?: string;
  backupFile?: string;
  skipUsers?: boolean;
}): Promise<SyncAndRestoreResult> {
  const skipUsers = Boolean(options.skipUsers);
  const env = assertSupabaseAdminReady();
  const admin = await getAdminClient();
  const backupBucket = options.backupBucket?.trim() || BACKUPS_BUCKET;

  const snapshotBefore = await collectBackendSnapshot(admin);
  const auditBefore = auditBackendState(snapshotBefore);

  const bucketExists = snapshotBefore.storageBuckets.some((b) => b.id === backupBucket);
  const backupObjectList =
    backupBucket === BACKUPS_BUCKET
      ? snapshotBefore.backupObjects
      : bucketExists
        ? await listBucketObjects(admin, backupBucket)
        : [];

  const { filesLoaded, manifest, warnings } =
    bucketExists && (backupObjectList.length > 0 || options.backupFile)
      ? await loadBackupsFromStorage(admin, backupBucket, backupObjectList, options.backupFile)
      : { filesLoaded: [], manifest: emptyManifest(), warnings: [] };

  if (skipUsers) {
    warnings.push(
      "skipUsers enabled: old auth.users, profiles, platform_admin_allowlist entries, and user-linked rows without a matching target account are excluded.",
    );
  }

  let plan = planBackupMerge(snapshotBefore, manifest, { skipUsers });

  const applied: SyncAndRestoreResult["applied"] = {
    bucketsCreated: [],
    authUsersCreated: 0,
    profilesUpserted: 0,
    businessesCreated: 0,
    businessesPatched: 0,
    membershipsCreated: 0,
    settingsCreated: 0,
    complianceCreated: 0,
    onboardingCreated: 0,
    warehousesCreated: 0,
    subscriptionsCreated: 0,
    allowlistAdded: 0,
    platformAdminsCreated: 0,
    affiliateApplicationsCreated: 0,
    affiliatePartnersCreated: 0,
    affiliateReferralsCreated: 0,
    affiliateCommissionsCreated: 0,
    affiliatePayoutsCreated: 0,
    productsCreated: 0,
    expensesCreated: 0,
  };

  if (!options.apply) {
    return {
      mode: "dry-run",
      env,
      auditBefore,
      backupFilesLoaded: filesLoaded,
      warnings,
      plan,
      applied,
    };
  }

  // 1. Ensure required Storage buckets exist
  for (const missingBucket of auditBefore.issues.missingStorageBuckets) {
    const config =
      missingBucket === PRODUCT_IMAGES_BUCKET
        ? {
            public: false,
            fileSizeLimit: 10 * 1024 * 1024,
            allowedMimeTypes: ["image/png", "image/jpeg", "image/jpg", "image/webp"],
          }
        : {
            public: false,
            fileSizeLimit: 50 * 1024 * 1024,
            allowedMimeTypes: ["application/json", "text/csv", "application/octet-stream"],
          };
    const { error } = await admin.storage.createBucket(missingBucket, config);
    if (error && !/already exists/i.test(error.message)) {
      throw new Error(`Failed creating storage bucket "${missingBucket}": ${error.message}`);
    }
    applied.bucketsCreated.push(missingBucket);
  }

  // 2. Restore missing Auth users first so live UUIDs exist for FK relationships (skipped when skipUsers is true)
  if (!skipUsers && plan.authUsersToCreate.length > 0) {
    for (const userSpec of plan.authUsersToCreate) {
      const { error } = await admin.auth.admin.createUser({
        email: userSpec.email,
        email_confirm: true,
        user_metadata: {
          ...(userSpec.fullName ? { full_name: userSpec.fullName } : {}),
          ...(userSpec.avatarUrl ? { avatar_url: userSpec.avatarUrl } : {}),
        },
      });
      if (error && !/already (been )?registered|exists/i.test(error.message)) {
        warnings.push(
          "A backed-up account could not be restored; review the restricted recovery logs.",
        );
      } else if (!error) {
        applied.authUsersCreated += 1;
      }
    }
    // Re-snapshot Auth users so newly generated UUIDs map cleanly into downstream inserts
    const refreshedSnapshot = await collectBackendSnapshot(admin);
    plan = planBackupMerge(refreshedSnapshot, manifest, { skipUsers });
  }

  // 3. Upsert profiles & insert businesses / memberships / configs in dependency order
  applied.profilesUpserted = skipUsers
    ? 0
    : await insertMissingRows(admin, "profiles", plan.profilesToUpsert, "id");
  applied.businessesCreated = await insertMissingRows(
    admin,
    "businesses",
    plan.businessesToInsert,
    "id",
  );
  for (const patch of plan.businessesToPatch) {
    const { id, ...fields } = patch;
    const { error } = await admin.from("businesses").update(fields).eq("id", id);
    if (error) throw new Error(`Failed patching business ${id}: ${error.message}`);
    applied.businessesPatched += 1;
  }
  applied.membershipsCreated = await insertMissingRows(
    admin,
    "user_businesses",
    plan.membershipsToInsert,
    "user_id,business_id",
  );
  applied.settingsCreated = await insertMissingRows(
    admin,
    "business_settings",
    plan.settingsToInsert,
    "business_id",
  );
  applied.complianceCreated = await insertMissingRows(
    admin,
    "business_compliance",
    plan.complianceToInsert,
    "business_id",
  );
  applied.onboardingCreated = await insertMissingRows(
    admin,
    "business_onboarding",
    plan.onboardingToInsert,
    "business_id",
  );
  applied.warehousesCreated = await insertMissingRows(admin, "warehouses", plan.warehousesToInsert);
  applied.subscriptionsCreated = await insertMissingRows(
    admin,
    "subscriptions",
    plan.subscriptionsToInsert,
    "business_id",
  );

  // 4. Platform admins & affiliate records
  applied.allowlistAdded = await insertMissingRows(
    admin,
    "platform_admin_allowlist",
    plan.allowlistToInsert,
    "email",
  );
  applied.platformAdminsCreated = await insertMissingRows(
    admin,
    "platform_admins",
    plan.platformAdminsToInsert,
    "user_id",
  );
  applied.affiliateApplicationsCreated = await insertMissingRows(
    admin,
    "affiliate_applications",
    plan.affiliateApplicationsToInsert,
  );
  applied.affiliatePartnersCreated = await insertMissingRows(
    admin,
    "affiliate_partners",
    plan.affiliatePartnersToInsert,
    "user_id",
  );
  applied.affiliateReferralsCreated = await insertMissingRows(
    admin,
    "affiliate_referrals",
    plan.affiliateReferralsToInsert,
  );
  applied.affiliatePayoutsCreated = await insertMissingRows(
    admin,
    "affiliate_payouts",
    plan.affiliatePayoutsToInsert,
  );
  applied.affiliateCommissionsCreated = await insertMissingRows(
    admin,
    "affiliate_commissions",
    plan.affiliateCommissionsToInsert,
  );

  // 5. Products & Expenses
  applied.productsCreated = await insertMissingRows(admin, "products", plan.productsToInsert);
  applied.expensesCreated = await insertMissingRows(admin, "expenses", plan.expensesToInsert);

  const snapshotAfter = await collectBackendSnapshot(admin);
  const auditAfter = auditBackendState(snapshotAfter);

  return {
    mode: "apply",
    env,
    auditBefore,
    auditAfter,
    backupFilesLoaded: filesLoaded,
    warnings,
    plan,
    applied,
  };
}
