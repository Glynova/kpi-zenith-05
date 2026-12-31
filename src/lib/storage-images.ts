import { supabase } from "@/integrations/supabase/client";
import {
  formatStorageUploadError,
  isBucketNotFoundError,
  type EnsureBucketsResult,
} from "@/lib/storage-buckets";
import { ensureWorkspaceStorageBuckets } from "@/lib/storage-buckets.functions";
import { extractBucketObjectPath, pickBusinessLogoCandidate } from "@/lib/supabase-sync";

export { extractBucketObjectPath, pickBusinessLogoCandidate };

const BUCKET = "product-images";
export const SIGNED_URL_TTL_SECONDS = 60;
export const SIGNED_URL_REFRESH_INTERVAL_MS = 45_000;
const SIGNED_URL_REFRESH_BUFFER_MS = 10_000;

type SignedCacheEntry = {
  url: string;
  expiresAt: number;
};

const signedUrlCache = new Map<string, SignedCacheEntry>();

export function clearImageSrcCache() {
  signedUrlCache.clear();
}

/** Resolves a stored value (storage path or external URL) to a viewable image src. */
export async function resolveImageSrc(value?: string | null, forceRefresh = false) {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const objectPath = extractBucketObjectPath(trimmed);
  if (!objectPath) {
    return /^(https?:|data:|blob:)/i.test(trimmed) ? trimmed : null;
  }

  const cached = signedUrlCache.get(objectPath);
  if (!forceRefresh && cached && cached.expiresAt - SIGNED_URL_REFRESH_BUFFER_MS > Date.now()) {
    return cached.url;
  }

  try {
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);
    if (error || !data?.signedUrl) return null;
    signedUrlCache.set(objectPath, {
      url: data.signedUrl,
      expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000,
    });
    return data.signedUrl;
  } catch {
    return null;
  }
}

/** Lists image object paths stored under `{businessId}/` (and common logo subfolders). */
export async function listBusinessStorageImagePaths(businessId: string): Promise<string[]> {
  if (!businessId) return [];
  const results: string[] = [];
  const foldersToCheck: string[] = [businessId];
  const checked = new Set<string>();

  while (foldersToCheck.length > 0) {
    const folder = foldersToCheck.shift()!;
    if (checked.has(folder)) continue;
    checked.add(folder);

    const { data, error } = await supabase.storage.from(BUCKET).list(folder, {
      limit: 100,
      sortBy: { column: "updated_at", order: "desc" },
    });
    if (error || !data) continue;

    for (const entry of data) {
      if (!entry.name || entry.name === ".emptyFolderPlaceholder") continue;
      const fullPath = `${folder}/${entry.name}`;
      if (entry.id == null) {
        if (
          foldersToCheck.length < 10 &&
          /^(logo|logos|brand|branding|business)$/i.test(entry.name)
        ) {
          foldersToCheck.push(fullPath);
        }
      } else {
        const clean = extractBucketObjectPath(fullPath);
        if (clean) results.push(clean);
      }
    }
  }

  return results;
}

export type LogoSyncResult = {
  logoUrl: string | null;
  status: "existing" | "normalized" | "restored" | "none";
  persisted: boolean;
};

/**
 * Normalizes legacy logo paths/URLs or automatically recovers an existing logo
 * from Supabase Storage (`product-images/{businessId}/...`).
 */
export async function syncBusinessLogoFromStorage(params: {
  businessId: string;
  currentLogoUrl?: string | null;
  excludedPaths?: Iterable<string | null | undefined>;
  canPersist?: boolean;
  persistFn?: (logoUrl: string) => Promise<void>;
}): Promise<LogoSyncResult> {
  const { businessId, currentLogoUrl, excludedPaths, canPersist = false, persistFn } = params;
  if (!businessId) return { logoUrl: null, status: "none", persisted: false };

  const currentTrimmed = currentLogoUrl?.trim() || null;
  const normalizedCurrent = extractBucketObjectPath(currentTrimmed);

  // Preserve verified external third-party image URLs untouched.
  if (currentTrimmed && !normalizedCurrent && /^(https?:|data:|blob:)/i.test(currentTrimmed)) {
    return { logoUrl: currentTrimmed, status: "existing", persisted: false };
  }

  const objectPaths = await listBusinessStorageImagePaths(businessId);
  const pathSet = new Set(objectPaths);

  // Case 1: Business already has a bucket path/URL pointing to an existing Storage object.
  if (normalizedCurrent && (objectPaths.length === 0 || pathSet.has(normalizedCurrent))) {
    const needsNormalization = normalizedCurrent !== currentTrimmed;
    let persisted = false;
    if (needsNormalization && canPersist && persistFn) {
      try {
        await persistFn(normalizedCurrent);
        persisted = true;
      } catch {
        persisted = false;
      }
    }
    return {
      logoUrl: normalizedCurrent,
      status: needsNormalization ? "normalized" : "existing",
      persisted,
    };
  }

  // Case 2: Missing or dangling logo reference — scan Storage bucket for a logo candidate.
  const candidate = pickBusinessLogoCandidate({
    businessId,
    objectPaths,
    excludedPaths,
  });

  if (!candidate) {
    return { logoUrl: normalizedCurrent ?? null, status: "none", persisted: false };
  }

  let persisted = false;
  if (canPersist && persistFn) {
    try {
      await persistFn(candidate);
      persisted = true;
    } catch {
      persisted = false;
    }
  }

  return {
    logoUrl: candidate,
    status: "restored",
    persisted,
  };
}

export type UploadProductImageInput = {
  businessId: string;
  path: string;
  file: File;
  cacheControl?: string;
  upsert?: boolean;
  contentType?: string;
};

type UploadClientLike = {
  upload: (
    path: string,
    file: File,
    options: { cacheControl?: string; upsert?: boolean; contentType?: string },
  ) => Promise<{ error: unknown | null }>;
};

const pendingBucketEnsures = new Map<string, Promise<EnsureBucketsResult>>();

function ensureBucketsOnce(
  businessId: string,
  ensureFn: (id: string) => Promise<EnsureBucketsResult>,
): Promise<EnsureBucketsResult> {
  const existing = pendingBucketEnsures.get(businessId);
  if (existing) return existing;
  const promise = ensureFn(businessId).finally(() => {
    pendingBucketEnsures.delete(businessId);
  });
  pendingBucketEnsures.set(businessId, promise);
  return promise;
}

/**
 * Core upload flow exported for unit testing: uploads directly first, and on
 * "Bucket not found" triggers the server bucket-provisioner once and retries once.
 */
export async function executeUploadWithBucketRecovery(
  input: UploadProductImageInput,
  deps: {
    uploadClient: UploadClientLike;
    ensureBuckets: (businessId: string) => Promise<EnsureBucketsResult>;
  },
): Promise<void> {
  const options = {
    ...(input.cacheControl ? { cacheControl: input.cacheControl } : {}),
    ...(typeof input.upsert === "boolean" ? { upsert: input.upsert } : {}),
    ...(input.contentType ? { contentType: input.contentType } : {}),
  };

  const firstAttempt = await deps.uploadClient.upload(input.path, input.file, options);
  if (!firstAttempt.error) return;

  if (!isBucketNotFoundError(firstAttempt.error)) {
    throw new Error(formatStorageUploadError(firstAttempt.error));
  }

  const ensured = await ensureBucketsOnce(input.businessId, deps.ensureBuckets);
  if (!ensured.ok) {
    throw new Error(ensured.message);
  }

  const retryAttempt = await deps.uploadClient.upload(input.path, input.file, options);
  if (retryAttempt.error) {
    throw new Error(formatStorageUploadError(retryAttempt.error));
  }
}

/**
 * Uploads a workspace asset (logo, staff avatar, product photo, or Form 2307 PDF)
 * to the private `product-images` bucket with automatic missing-bucket recovery.
 */
export async function uploadToProductImagesBucket(input: UploadProductImageInput): Promise<void> {
  await executeUploadWithBucketRecovery(input, {
    uploadClient: supabase.storage.from(BUCKET),
    ensureBuckets: async (businessId) => {
      try {
        return await ensureWorkspaceStorageBuckets({ data: { businessId } });
      } catch (err) {
        return {
          ok: false,
          code: "provision_failed",
          message: formatStorageUploadError(err, "Could not initialize storage bucket."),
        };
      }
    },
  });
}
