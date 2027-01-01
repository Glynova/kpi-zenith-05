import { validateStorageObjectPath } from "@/lib/supabase-sync";

export const PRODUCT_IMAGES_BUCKET = "product-images";
export const BACKUPS_BUCKET = "backups";

export const PRODUCT_IMAGES_MAX_BYTES = 10 * 1024 * 1024;
export const BACKUPS_MAX_BYTES = 50 * 1024 * 1024;

export const PRODUCT_IMAGES_ALLOWED_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
] as const;

export const BACKUPS_ALLOWED_MIME_TYPES = [
  "application/json",
  "text/csv",
  "application/octet-stream",
] as const;

export const REQUIRED_STORAGE_BUCKET_CONFIGS = [
  {
    id: PRODUCT_IMAGES_BUCKET,
    public: false,
    fileSizeLimit: PRODUCT_IMAGES_MAX_BYTES,
    allowedMimeTypes: [...PRODUCT_IMAGES_ALLOWED_MIME_TYPES],
  },
  {
    id: BACKUPS_BUCKET,
    public: false,
    fileSizeLimit: BACKUPS_MAX_BYTES,
    allowedMimeTypes: [...BACKUPS_ALLOWED_MIME_TYPES],
  },
] as const;

/**
 * Detects Supabase Storage errors caused by a missing bucket.
 */
export function isBucketNotFoundError(error: unknown): boolean {
  if (!error) return false;
  const errObj = error as {
    message?: unknown;
    error?: unknown;
    statusCode?: unknown;
    status?: unknown;
  };
  const message =
    error instanceof Error
      ? error.message
      : `${String(errObj.message ?? "")} ${String(errObj.error ?? "")}`;
  const status = String(errObj.statusCode ?? errObj.status ?? "");
  return (
    /bucket not found|nosuchbucket|no such bucket|bucket .*does not exist/i.test(message) ||
    (status === "404" && /bucket/i.test(message))
  );
}

/**
 * Verifies an uploaded image object path stays strictly inside `{businessId}/...`.
 */
export function validateBusinessStoragePath(businessId: string, objectPath: string): string | null {
  const biz = businessId.trim();
  if (!biz) return null;
  const safe = validateStorageObjectPath(objectPath);
  if (!safe) return null;
  if (!safe.startsWith(`${biz}/`)) return null;
  return safe;
}

type StorageUploadClient = {
  storage: {
    from: (bucket: string) => {
      upload: (
        path: string,
        fileBody: File | Blob,
        fileOptions?: { cacheControl?: string; upsert?: boolean; contentType?: string },
      ) => Promise<{ error: unknown | null }>;
    };
  };
};

/**
 * Uploads an image to `product-images`. If Supabase reports "Bucket not found",
 * triggers the authenticated server helper to create both required private buckets
 * and retries the upload once.
 */
export async function uploadProductImageWithRetry(params: {
  client: StorageUploadClient;
  businessId: string;
  path: string;
  file: File | Blob;
  contentType?: string;
  cacheControl?: string;
  upsert?: boolean;
  ensureBuckets?: () => Promise<unknown>;
}): Promise<{ error: unknown | null; retriedAfterEnsure: boolean }> {
  const safePath = validateBusinessStoragePath(params.businessId, params.path);
  if (!safePath) {
    return {
      error: new Error("Invalid storage path for this business."),
      retriedAfterEnsure: false,
    };
  }

  const options = {
    cacheControl: params.cacheControl ?? "3600",
    upsert: params.upsert ?? false,
    contentType: params.contentType,
  };

  const first = await params.client.storage
    .from(PRODUCT_IMAGES_BUCKET)
    .upload(safePath, params.file, options);

  if (!first.error || !isBucketNotFoundError(first.error)) {
    return { error: first.error ?? null, retriedAfterEnsure: false };
  }

  const ensureFn = params.ensureBuckets ?? defaultEnsureBucketsForBusiness(params.businessId);
  try {
    await ensureFn();
  } catch (ensureErr) {
    return { error: ensureErr, retriedAfterEnsure: false };
  }

  const second = await params.client.storage
    .from(PRODUCT_IMAGES_BUCKET)
    .upload(safePath, params.file, options);

  return { error: second.error ?? null, retriedAfterEnsure: true };
}

function defaultEnsureBucketsForBusiness(businessId: string): () => Promise<unknown> {
  return async () => {
    const { ensureProductImagesBucket } = await import("@/lib/storage.functions");
    return ensureProductImagesBucket({ data: { businessId } });
  };
}
