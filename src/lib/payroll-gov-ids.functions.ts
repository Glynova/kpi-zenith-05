/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import {
  getEmployeeGovIdEncryptionStatusCore,
  listMaskedEmployeeGovIdsCore,
  revealEmployeeGovIdCore,
  saveEmployeeGovIdCore,
  type MaskedEmployeeGovId,
  type RevealedEmployeeGovId,
} from "./payroll-gov-ids.server";

const BusinessInputSchema = z.object({
  businessId: z.string().uuid(),
});

const ListInputSchema = z.object({
  businessId: z.string().uuid(),
  employeeId: z.string().uuid(),
});

const SaveInputSchema = z.object({
  businessId: z.string().uuid(),
  employeeId: z.string().uuid(),
  countryCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/),
  idType: z.string().trim().min(1).max(48),
  value: z.string().trim().min(1).max(128),
  pattern: z.string().max(200).optional(),
});

const RevealInputSchema = z.object({
  businessId: z.string().uuid(),
  employeeId: z.string().uuid(),
  countryCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{2}$/),
  idType: z.string().trim().min(1).max(48),
});

export const getEmployeeGovIdEncryptionStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => BusinessInputSchema.parse(raw))
  .handler(async ({ data, context }) => {
    return getEmployeeGovIdEncryptionStatusCore({
      supabase: context.supabase as any,
      businessId: data.businessId,
    });
  });

export const listMaskedEmployeeGovIds = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => ListInputSchema.parse(raw))
  .handler(async ({ data, context }): Promise<MaskedEmployeeGovId[]> => {
    return listMaskedEmployeeGovIdsCore({
      supabase: context.supabase as any,
      businessId: data.businessId,
      employeeId: data.employeeId,
    });
  });

export const saveEmployeeGovId = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => SaveInputSchema.parse(raw))
  .handler(async ({ data, context }): Promise<MaskedEmployeeGovId> => {
    return saveEmployeeGovIdCore({
      supabase: context.supabase as any,
      businessId: data.businessId,
      employeeId: data.employeeId,
      countryCode: data.countryCode,
      idType: data.idType,
      value: data.value,
      pattern: data.pattern,
      actorUserId: (context as any).user?.id ?? null,
    });
  });

export const revealEmployeeGovId = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((raw: unknown) => RevealInputSchema.parse(raw))
  .handler(async ({ data, context }): Promise<RevealedEmployeeGovId> => {
    return revealEmployeeGovIdCore({
      supabase: context.supabase as any,
      businessId: data.businessId,
      employeeId: data.employeeId,
      countryCode: data.countryCode,
      idType: data.idType,
    });
  });
