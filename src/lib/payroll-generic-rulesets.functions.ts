/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { PAY_FREQUENCY_VALUES } from "./payroll/packs/generic-pack";
import {
  activateGenericRulesetCore,
  cloneGenericRulesetCore,
  createGenericRulesetDraftCore,
  deleteGenericRulesetDraftCore,
  getGenericRulesetDraftCore,
  listGenericRulesetsCore,
  retireOrCloseGenericRulesetCore,
  simulateGenericRulesetCore,
  updateGenericRulesetDraftCore,
} from "./payroll-generic-rulesets.server";

import type { Json } from "@/integrations/supabase/types";
import type { StatutoryRulesetRecord } from "./payroll/types";

/**
 * `StatutoryRulesetRecord.data` is typed `unknown` because each pack validates it
 * with its own Zod schema. Server functions must return a provably serializable
 * shape, so the payload is narrowed to the database's JSON type on the way out.
 */
type SerializableStatutoryRulesetRecord = Omit<StatutoryRulesetRecord, "data"> & { data: Json };

function toSerializableRuleset(
  record: StatutoryRulesetRecord,
): SerializableStatutoryRulesetRecord {
  return { ...record, data: (record.data ?? null) as Json };
}

const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date.");

const ListInputSchema = z.object({
  businessId: z.string().uuid(),
  legalEntityId: z.string().uuid(),
});

const RulesetIdInputSchema = z.object({
  businessId: z.string().uuid(),
  legalEntityId: z.string().uuid(),
  rulesetId: z.string().uuid(),
});

const CreateDraftInputSchema = z.object({
  businessId: z.string().uuid(),
  legalEntityId: z.string().uuid(),
  version: z.string().trim().min(1).max(32),
  effectiveFrom: IsoDateSchema,
  effectiveTo: IsoDateSchema.nullable().optional(),
  data: z.unknown(),
});

const UpdateDraftInputSchema = CreateDraftInputSchema.extend({
  rulesetId: z.string().uuid(),
});

const CloneInputSchema = z.object({
  businessId: z.string().uuid(),
  legalEntityId: z.string().uuid(),
  sourceRulesetId: z.string().uuid(),
  newVersion: z.string().trim().min(1).max(32),
  effectiveFrom: IsoDateSchema,
  effectiveTo: IsoDateSchema.nullable().optional(),
});

const RetireOrCloseInputSchema = z.object({
  businessId: z.string().uuid(),
  legalEntityId: z.string().uuid(),
  rulesetId: z.string().uuid(),
  action: z.enum(["retire", "close_effective_to"]),
  effectiveTo: IsoDateSchema.nullable().optional(),
});

const SimulateInputSchema = z.object({
  businessId: z.string().uuid(),
  legalEntityId: z.string().uuid(),
  rulesetData: z.unknown(),
  sampleGrossPay: z
    .string()
    .trim()
    .regex(/^\d+(?:\.\d{1,10})?$/),
  sampleBasicPay: z
    .string()
    .trim()
    .regex(/^\d+(?:\.\d{1,10})?$/)
    .nullable()
    .optional(),
  payFrequency: z.enum(PAY_FREQUENCY_VALUES).optional(),
});

export const listGenericRulesetsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => ListInputSchema.parse(raw))
  .handler(async ({ data, context }) => {
    const result = await listGenericRulesetsCore({
      supabase: context.supabase as any,
      businessId: data.businessId,
      legalEntityId: data.legalEntityId,
    });
    return { ...result, rulesets: result.rulesets.map(toSerializableRuleset) };
  });

export const getGenericRulesetDraftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => RulesetIdInputSchema.parse(raw))
  .handler(async ({ data, context }) =>
    toSerializableRuleset(
      await getGenericRulesetDraftCore({
        supabase: context.supabase as any,
        businessId: data.businessId,
        legalEntityId: data.legalEntityId,
        rulesetId: data.rulesetId,
      }),
    ),
  );

export const createGenericRulesetDraftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => CreateDraftInputSchema.parse(raw))
  .handler(async ({ data, context }) =>
    toSerializableRuleset(
      await createGenericRulesetDraftCore({
        supabase: context.supabase as any,
        businessId: data.businessId,
        legalEntityId: data.legalEntityId,
        version: data.version,
        effectiveFrom: data.effectiveFrom,
        effectiveTo: data.effectiveTo,
        data: data.data,
      }),
    ),
  );

export const updateGenericRulesetDraftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => UpdateDraftInputSchema.parse(raw))
  .handler(async ({ data, context }) =>
    toSerializableRuleset(
      await updateGenericRulesetDraftCore({
        supabase: context.supabase as any,
        businessId: data.businessId,
        legalEntityId: data.legalEntityId,
        rulesetId: data.rulesetId,
        version: data.version,
        effectiveFrom: data.effectiveFrom,
        effectiveTo: data.effectiveTo,
        data: data.data,
      }),
    ),
  );

export const cloneGenericRulesetFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => CloneInputSchema.parse(raw))
  .handler(async ({ data, context }) =>
    toSerializableRuleset(
      await cloneGenericRulesetCore({
        supabase: context.supabase as any,
        businessId: data.businessId,
        legalEntityId: data.legalEntityId,
        sourceRulesetId: data.sourceRulesetId,
        newVersion: data.newVersion,
        effectiveFrom: data.effectiveFrom,
        effectiveTo: data.effectiveTo,
      }),
    ),
  );

export const activateGenericRulesetFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => RulesetIdInputSchema.parse(raw))
  .handler(async ({ data, context }) =>
    toSerializableRuleset(
      await activateGenericRulesetCore({
        supabase: context.supabase as any,
        businessId: data.businessId,
        legalEntityId: data.legalEntityId,
        rulesetId: data.rulesetId,
      }),
    ),
  );

export const retireOrCloseGenericRulesetFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => RetireOrCloseInputSchema.parse(raw))
  .handler(async ({ data, context }) =>
    toSerializableRuleset(
      await retireOrCloseGenericRulesetCore({
        supabase: context.supabase as any,
        businessId: data.businessId,
        legalEntityId: data.legalEntityId,
        rulesetId: data.rulesetId,
        action: data.action,
        effectiveTo: data.effectiveTo,
      }),
    ),
  );

export const deleteGenericRulesetDraftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => RulesetIdInputSchema.parse(raw))
  .handler(async ({ data, context }) =>
    deleteGenericRulesetDraftCore({
      supabase: context.supabase as any,
      businessId: data.businessId,
      legalEntityId: data.legalEntityId,
      rulesetId: data.rulesetId,
    }),
  );

export const simulateGenericRulesetFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => SimulateInputSchema.parse(raw))
  .handler(async ({ data, context }) =>
    simulateGenericRulesetCore({
      supabase: context.supabase as any,
      businessId: data.businessId,
      legalEntityId: data.legalEntityId,
      rulesetData: data.rulesetData,
      sampleGrossPay: data.sampleGrossPay,
      sampleBasicPay: data.sampleBasicPay,
      payFrequency: data.payFrequency,
    }),
  );
