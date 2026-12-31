import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { classifySupabaseServiceRoleKey, readServerSupabaseEnv } from "@/lib/env";
import {
  formatStorageSetupMessage,
  isBucketAlreadyExistsError,
  STORAGE_BUCKET_SPECS,
  type EnsureBucketsResult,
} from "@/lib/storage-buckets";

const EnsureStorageBucketsInputSchema = z.object({
  businessId: z.string().uuid("Invalid workspace ID."),
});

/**
 * Authenticated server-side fallback that idempotently creates the allowlisted
 * private Supabase Storage buckets (`product-images` and `backups`).
 * Callers must hold an active write membership for `businessId`.
 */
export const ensureWorkspaceStorageBuckets = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => EnsureStorageBucketsInputSchema.parse(input))
  .handler(async ({ context, data }): Promise<EnsureBucketsResult> => {
    // 1. Verify caller has active write access to the target workspace.
    const { data: canWrite, error: permError } = await context.supabase.rpc("can_write_business", {
      _business_id: data.businessId,
    });
    if (permError || canWrite !== true) {
      return {
        ok: false,
        code: "forbidden",
        message: "You do not have permission to initialize storage for this workspace.",
      };
    }

    // 2. Verify server-only service-role credentials are configured safely.
    const { url, serviceRoleKey } = readServerSupabaseEnv();
    if (!url || !serviceRoleKey) {
      return {
        ok: false,
        code: "service_role_missing",
        message: formatStorageSetupMessage("server storage admin key is not configured"),
      };
    }
    if (classifySupabaseServiceRoleKey(serviceRoleKey) === "publishable_mistake") {
      return {
        ok: false,
        code: "service_role_invalid",
        message: formatStorageSetupMessage("server storage admin key is invalid"),
      };
    }

    // 3. Provision only allowlisted private buckets via the admin client.
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: existingBuckets, error: listError } = await supabaseAdmin.storage.listBuckets();
      if (listError) {
        return {
          ok: false,
          code: "provision_failed",
          message: formatStorageSetupMessage("could not inspect storage buckets"),
        };
      }

      const existingIds = new Set((existingBuckets ?? []).map((b) => b.id));
      const created: string[] = [];
      const existing: string[] = [];

      for (const spec of STORAGE_BUCKET_SPECS) {
        if (existingIds.has(spec.id)) {
          existing.push(spec.id);
          continue;
        }
        const { error: createError } = await supabaseAdmin.storage.createBucket(spec.id, {
          public: spec.public,
          fileSizeLimit: spec.fileSizeLimit,
          allowedMimeTypes: [...spec.allowedMimeTypes],
        });
        if (createError && !isBucketAlreadyExistsError(createError)) {
          return {
            ok: false,
            code: "provision_failed",
            message: formatStorageSetupMessage(`could not create ${spec.id}`),
          };
        }
        if (createError && isBucketAlreadyExistsError(createError)) {
          existing.push(spec.id);
        } else {
          created.push(spec.id);
        }
      }

      return { ok: true, created, existing };
    } catch {
      return {
        ok: false,
        code: "provision_failed",
        message: formatStorageSetupMessage(),
      };
    }
  });
