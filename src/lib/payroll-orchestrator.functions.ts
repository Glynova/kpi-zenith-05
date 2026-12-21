/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { PAY_FREQUENCY_VALUES } from "./payroll/packs/generic-pack";
import {
  computePayrollBatchCore,
  getShadowEvaluationReportCore,
  type ComputePayrollBatchResult,
  type ShadowEvaluationReportResult,
} from "./payroll-orchestrator.server";

const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date.");

const NullableFiniteNumber = z.number().finite().nullable().optional();

const StaffStatutoryConfigInputSchema = z
  .object({
    mode: z.enum(["off", "auto", "manual"]).optional(),
    taxStatus: z.string().trim().max(32).optional(),
    includeSss: z.boolean().optional(),
    includePhilHealth: z.boolean().optional(),
    includePagIbig: z.boolean().optional(),
    includeWithholdingTax: z.boolean().optional(),
    manualSss: NullableFiniteNumber,
    manualPhilHealth: NullableFiniteNumber,
    manualPagIbig: NullableFiniteNumber,
    manualWithholdingTax: NullableFiniteNumber,
  })
  .nullable()
  .optional();

const PayrollBatchItemSchema = z.object({
  employeeId: z.string().trim().min(1).max(128),
  periodStart: IsoDateSchema.nullable().optional(),
  periodEnd: IsoDateSchema,
  periodGrossPay: z.number().finite(),
  periodBasicPay: z
    .union([z.number().finite(), z.string().trim().max(64)])
    .nullable()
    .optional(),
  payFrequency: z.enum(PAY_FREQUENCY_VALUES).nullable().optional(),
  periodFactor: z.number().finite().positive(),
  config: StaffStatutoryConfigInputSchema,
  legacySource: z.string().trim().max(64).nullable().optional(),
  workCountry: z.string().trim().max(16).nullable().optional(),
  taxResidency: z.string().trim().max(16).nullable().optional(),
  legalEntityId: z.string().trim().max(128).nullable().optional(),
  legalEntityCountryCode: z.string().trim().max(16).nullable().optional(),
  legalEntityCurrencyCode: z.string().trim().max(16).nullable().optional(),
  legalEntityLocale: z.string().trim().max(32).nullable().optional(),
});

const ComputePayrollBatchInputSchema = z.object({
  businessId: z.string().uuid(),
  items: z.array(PayrollBatchItemSchema).max(500),
});

const ShadowCycleWindowSchema = z.object({
  periodStart: IsoDateSchema,
  periodEnd: IsoDateSchema,
});

const GetShadowEvaluationReportInputSchema = z.object({
  businessId: z.string().uuid(),
  legalEntityId: z.string().uuid(),
  cycles: z.array(ShadowCycleWindowSchema).max(60).optional(),
  dateFrom: IsoDateSchema.optional(),
  dateTo: IsoDateSchema.optional(),
  timeoutThresholdPct: z.number().finite().positive().max(100).optional(),
  minPayCycles: z.number().int().positive().max(24).optional(),
  minComparedCoveragePct: z.number().finite().min(0).max(100).optional(),
  minEvaluations: z.number().int().min(0).max(100_000).optional(),
});

export const computePayrollBatchFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => ComputePayrollBatchInputSchema.parse(raw))
  .handler(async ({ data, context }): Promise<ComputePayrollBatchResult> => {
    return computePayrollBatchCore({
      supabase: context.supabase as any,
      businessId: data.businessId,
      items: data.items,
    });
  });

export const getShadowEvaluationReportFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => GetShadowEvaluationReportInputSchema.parse(raw))
  .handler(async ({ data, context }): Promise<ShadowEvaluationReportResult> => {
    return getShadowEvaluationReportCore({
      supabase: context.supabase as any,
      input: data,
    });
  });
