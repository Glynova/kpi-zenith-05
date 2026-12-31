import { BACKUPS_BUCKET, PRODUCT_IMAGES_BUCKET } from "@/lib/supabase-sync";

export const STORAGE_SETUP_SQL_PATH =
  "supabase/migrations/20261231000100_fix_storage_buckets_and_rls.sql";

export type StorageBucketSpec = {
  id: typeof PRODUCT_IMAGES_BUCKET | typeof BACKUPS_BUCKET;
  public: false;
  fileSizeLimit: number;
  allowedMimeTypes: readonly string[];
};

/** Allowlisted private storage bucket definitions kept in sync with SQL migrations. */
export const STORAGE_BUCKET_SPECS: readonly StorageBucketSpec[] = [
  {
    id: PRODUCT_IMAGES_BUCKET,
    public: false,
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: ["image/png", "image/jpeg", "image/jpg", "image/webp", "application/pdf"],
  },
  {
    id: BACKUPS_BUCKET,
    public: false,
    fileSizeLimit: 50 * 1024 * 1024,
    allowedMimeTypes: ["application/json", "text/csv", "application/octet-stream"],
  },
] as const;

export type EnsureBucketsResult =
  | {
      ok: true;
      created: string[];
      existing: string[];
    }
  | {
      ok: false;
      code: "forbidden" | "service_role_missing" | "service_role_invalid" | "provision_failed";
      message: string;
    };

function readErrorText(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (typeof error === "object") {
    const obj = error as { message?: unknown; error?: unknown };
    const parts = [
      typeof obj.message === "string" ? obj.message : "",
      typeof obj.error === "string" ? obj.error : "",
    ].filter(Boolean);
    return parts.join(" ");
  }
  return "";
}

function readErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const obj = error as { status?: unknown; statusCode?: unknown };
  const raw = obj.status ?? obj.statusCode;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) return Number(raw.trim());
  return null;
}

/** Returns true when a Supabase Storage error indicates the target bucket does not exist. */
export function isBucketNotFoundError(error: unknown): boolean {
  const message = readErrorText(error);
  if (/bucket\s+not\s+found|no\s+such\s+bucket|bucket\s+does\s+not\s+exist/i.test(message)) {
    return true;
  }
  const status = readErrorStatus(error);
  if (status === 404 && /bucket/i.test(message)) {
    return true;
  }
  return false;
}

/** Returns true when a Supabase Storage createBucket error means the bucket was created concurrently. */
export function isBucketAlreadyExistsError(error: unknown): boolean {
  const message = readErrorText(error);
  if (/already\s+exists|duplicate/i.test(message)) return true;
  return readErrorStatus(error) === 409;
}

export function formatStorageSetupMessage(detail?: string): string {
  const base =
    "File storage is not initialized on Supabase yet. Run the storage setup SQL script once in your Supabase SQL Editor and try again.";
  return detail ? `${base} (${detail})` : base;
}

/** Maps raw Supabase Storage upload errors to actionable, user-friendly messages. */
export function formatStorageUploadError(
  error: unknown,
  fallbackMessage = "Upload failed",
): string {
  if (isBucketNotFoundError(error)) {
    return formatStorageSetupMessage();
  }
  const message = readErrorText(error).trim();
  if (/row-level security|violates row-level security|permission denied/i.test(message)) {
    return "Storage upload permission is missing or your account cannot write to this workspace. Run the storage setup SQL script in Supabase and confirm your workspace role.";
  }
  return message || fallbackMessage;
}
