/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import {
  confirmLegalEntityCountryCore,
  type ConfirmLegalEntityCountryResult,
} from "./payroll-legal-entities.server";

const ConfirmCountryInputSchema = z.object({
  businessId: z.string().uuid(),
  legalEntityId: z.string().uuid(),
  countryCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/),
  currencyCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/)
    .nullable()
    .optional(),
  locale: z
    .string()
    .trim()
    .regex(/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/)
    .nullable()
    .optional(),
});

export const confirmLegalEntityCountryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => ConfirmCountryInputSchema.parse(raw))
  .handler(async ({ data, context }): Promise<ConfirmLegalEntityCountryResult> => {
    return confirmLegalEntityCountryCore({
      supabase: context.supabase as any,
      businessId: data.businessId,
      legalEntityId: data.legalEntityId,
      countryCode: data.countryCode,
      currencyCode: data.currencyCode,
      locale: data.locale,
    });
  });
