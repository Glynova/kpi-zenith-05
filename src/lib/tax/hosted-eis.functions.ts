/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readServerEnv } from "@/lib/env";
import { isMissingSchemaTableError } from "@/lib/schema-cache-fallback";

export type HostedEisFlagPayload = {
  hosted_eis_provider_mode: boolean;
  accreditation_status: string;
  compliance_note: string;
};

export const DEFAULT_HOSTED_EIS_FLAG: HostedEisFlagPayload = {
  hosted_eis_provider_mode: false,
  accreditation_status: "not_accredited",
  compliance_note:
    "Verify against BIR RMC 110-2026 accreditation requirements before offering hosted e-invoicing.",
};

/**
 * Reads ONLY the single non-secret `rmc_110_2026_hosted_eis` compliance flag
 * from `public.platform_settings` via `service_role`, keeping the full
 * `platform_settings` table strictly locked down from browser clients.
 */
export const getHostedEisFlag = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<HostedEisFlagPayload> => {
    const hasAdminCreds = Boolean(
      readServerEnv("SUPABASE_URL") && readServerEnv("SUPABASE_SERVICE_ROLE_KEY"),
    );
    if (!hasAdminCreds) {
      return DEFAULT_HOSTED_EIS_FLAG;
    }

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await (supabaseAdmin as any)
        .from("platform_settings")
        .select("value")
        .eq("key", "rmc_110_2026_hosted_eis")
        .maybeSingle();

      if (error) {
        if (isMissingSchemaTableError(error)) return DEFAULT_HOSTED_EIS_FLAG;
        return DEFAULT_HOSTED_EIS_FLAG;
      }

      const raw = data?.value;
      if (!raw || typeof raw !== "object") return DEFAULT_HOSTED_EIS_FLAG;

      return {
        hosted_eis_provider_mode: Boolean(raw.hosted_eis_provider_mode),
        accreditation_status:
          typeof raw.accreditation_status === "string" && raw.accreditation_status.trim()
            ? raw.accreditation_status
            : DEFAULT_HOSTED_EIS_FLAG.accreditation_status,
        compliance_note:
          typeof raw.compliance_note === "string" && raw.compliance_note.trim()
            ? raw.compliance_note
            : DEFAULT_HOSTED_EIS_FLAG.compliance_note,
      };
    } catch {
      return DEFAULT_HOSTED_EIS_FLAG;
    }
  });
