/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { normalizeDemoPlanSlug, normalizeDemoSourcePage } from "@/lib/demo-requests";
import { readServerEnv } from "@/lib/env";

export const submitDemoRequest = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        email: z.string().trim().email("Enter a valid work email, like you@company.com.").max(254),
        sourcePage: z.string().max(120).optional(),
        selectedPlanSlug: z.string().max(64).nullish(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const sourcePage = normalizeDemoSourcePage(data.sourcePage);
    const selectedPlanSlug = normalizeDemoPlanSlug(data.selectedPlanSlug);

    const serverUrl = readServerEnv("SUPABASE_URL");
    const serviceRole = readServerEnv("SUPABASE_SERVICE_ROLE_KEY");
    if (!serverUrl || !serviceRole) {
      return {
        ok: true as const,
        mode: "preview" as const,
        sourcePage,
        selectedPlanSlug,
      };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { submitDemoRequestRecord } = await import("@/lib/demo-requests.server");
    const record = await submitDemoRequestRecord(supabaseAdmin as any, {
      email: data.email,
      sourcePage,
      selectedPlanSlug,
    });

    return {
      ok: true as const,
      mode: "server" as const,
      request: record,
    };
  });
