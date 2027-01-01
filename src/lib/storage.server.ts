/* eslint-disable @typescript-eslint/no-explicit-any */
import { REQUIRED_STORAGE_BUCKET_CONFIGS } from "@/lib/storage-upload";

export type EnsureBucketsResult = {
  ensured: string[];
  created: string[];
};

/**
 * Ensures both required private Supabase Storage buckets (`product-images` and `backups`)
 * exist with locked privacy, file size limits, and allowed MIME types.
 * Server-only — requires a Supabase service-role client.
 */
export async function ensureRequiredStorageBuckets(admin: any): Promise<EnsureBucketsResult> {
  const { data: existingBuckets, error: listError } = await admin.storage.listBuckets();
  if (listError) {
    throw new Error(`Could not inspect storage buckets: ${listError.message}`);
  }

  const existingIds = new Set(
    ((existingBuckets ?? []) as Array<{ id?: string; name?: string }>).map((b) => b.id ?? b.name),
  );

  const ensured: string[] = [];
  const created: string[] = [];

  for (const cfg of REQUIRED_STORAGE_BUCKET_CONFIGS) {
    if (existingIds.has(cfg.id)) {
      ensured.push(cfg.id);
      continue;
    }

    const { error: createError } = await admin.storage.createBucket(cfg.id, {
      public: cfg.public,
      fileSizeLimit: cfg.fileSizeLimit,
      allowedMimeTypes: [...cfg.allowedMimeTypes],
    });

    if (createError && !/already exists|duplicate/i.test(String(createError.message ?? ""))) {
      throw new Error(`Could not create storage bucket "${cfg.id}": ${createError.message}`);
    }

    ensured.push(cfg.id);
    if (!createError) {
      created.push(cfg.id);
    }
  }

  return { ensured, created };
}
