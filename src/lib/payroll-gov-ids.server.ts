/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  decryptGovernmentId,
  encryptGovernmentId,
  type PayrollKeyRing,
} from "@/lib/payroll-crypto.server";

import { PAYROLL_TABLES } from "./payroll/engine-flag";

export const GOV_ID_AUTHORIZED_ROLES = new Set(["owner", "admin", "hr"]);
export const REVEAL_AUTO_MASK_MS = 30_000;

export interface MaskedEmployeeGovId {
  id: string;
  countryCode: string;
  idType: string;
  maskedLast4: string;
  keyId: string;
  updatedAt: string | null;
}

export interface RevealedEmployeeGovId {
  countryCode: string;
  idType: string;
  plaintext: string;
  maskedLast4: string;
  autoMaskAfterMs: number;
}

async function assertGovIdAccess(supabase: any, businessId: string): Promise<string> {
  const { data: role, error } = await supabase.rpc("business_role", {
    _business_id: businessId,
  });
  const normalizedRole = String(role ?? "").toLowerCase();
  if (error || !GOV_ID_AUTHORIZED_ROLES.has(normalizedRole)) {
    throw new Error("Only owner, admin, or HR roles can view or update government IDs.");
  }
  return normalizedRole;
}

/**
 * Lists masked-only metadata (`masked_last4`) for an employee's government IDs.
 * Never selects or returns ciphertext or plaintext.
 */
export async function listMaskedEmployeeGovIdsCore(params: {
  supabase: any;
  businessId: string;
  employeeId: string;
}): Promise<MaskedEmployeeGovId[]> {
  await assertGovIdAccess(params.supabase, params.businessId);

  const { data, error } = await params.supabase
    .from(PAYROLL_TABLES.employeeGovernmentIds)
    .select("id, country_code, id_type, masked_last4, key_id, updated_at")
    .eq("business_id", params.businessId)
    .eq("employee_id", params.employeeId)
    .order("id_type", { ascending: true });

  if (error) {
    throw new Error(`Could not load employee government IDs: ${error.message}`);
  }

  return (Array.isArray(data) ? data : []).map((row: Record<string, unknown>) => ({
    id: String(row.id),
    countryCode: String(row.country_code),
    idType: String(row.id_type),
    maskedLast4: String(row.masked_last4),
    keyId: String(row.key_id),
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
  }));
}

/**
 * Encrypts a government ID server-side with AES-256-GCM bound to `businessId|employeeId|idType`
 * and stores only ciphertext, keyId, and maskedLast4. Returns masked metadata only.
 */
export async function saveEmployeeGovIdCore(params: {
  supabase: any;
  businessId: string;
  employeeId: string;
  countryCode: string;
  idType: string;
  value: string;
  actorUserId?: string | null;
  pattern?: string;
  keyRing?: PayrollKeyRing;
}): Promise<MaskedEmployeeGovId> {
  await assertGovIdAccess(params.supabase, params.businessId);

  const countryCode = params.countryCode.trim().toUpperCase();
  const idType = params.idType.trim().toUpperCase();
  const cleanValue = params.value.trim();

  if (!/^[A-Z]{2}$/.test(countryCode)) {
    throw new Error("Invalid country code.");
  }
  if (!idType || idType.length > 48) {
    throw new Error("Invalid government ID type.");
  }
  if (!cleanValue) {
    throw new Error("Government ID value cannot be empty.");
  }
  if (params.pattern) {
    const regex = new RegExp(params.pattern);
    if (!regex.test(cleanValue)) {
      throw new Error(`Value does not match the expected ${idType} format.`);
    }
  }

  // Verify employee belongs to this business before writing.
  const { data: employee, error: empErr } = await params.supabase
    .from("employees")
    .select("id")
    .eq("business_id", params.businessId)
    .eq("id", params.employeeId)
    .maybeSingle();

  if (empErr || !employee) {
    throw new Error("Employee record not found in this workspace.");
  }

  const encrypted = encryptGovernmentId(
    cleanValue,
    { businessId: params.businessId, employeeId: params.employeeId, idType },
    params.keyRing,
  );

  const { data, error } = await params.supabase
    .from(PAYROLL_TABLES.employeeGovernmentIds)
    .upsert(
      {
        business_id: params.businessId,
        employee_id: params.employeeId,
        country_code: countryCode,
        id_type: idType,
        ciphertext: encrypted.ciphertext,
        key_id: encrypted.keyId,
        masked_last4: encrypted.maskedLast4,
        updated_by: params.actorUserId ?? null,
      },
      { onConflict: "employee_id,country_code,id_type" },
    )
    .select("id, country_code, id_type, masked_last4, key_id, updated_at")
    .single();

  if (error || !data) {
    throw new Error(`Could not save government ID: ${error?.message ?? "unknown error"}`);
  }

  return {
    id: String(data.id),
    countryCode: String(data.country_code),
    idType: String(data.id_type),
    maskedLast4: String(data.masked_last4),
    keyId: String(data.key_id),
    updatedAt: typeof data.updated_at === "string" ? data.updated_at : null,
  };
}

/**
 * Audited reveal flow:
 * 1. Verifies caller has `owner`, `admin`, or `hr` role in `businessId`.
 * 2. Fetches encrypted record strictly scoped to `businessId` + `employeeId` + `countryCode` + `idType`.
 * 3. Calls `public.log_gov_id_reveal` RPC BEFORE decrypting — if auditing fails, plaintext is never returned.
 * 4. Decrypts server-side with AAD binding and returns plaintext once for short-lived client display.
 */
export async function revealEmployeeGovIdCore(params: {
  supabase: any;
  businessId: string;
  employeeId: string;
  countryCode: string;
  idType: string;
  keyRing?: PayrollKeyRing;
}): Promise<RevealedEmployeeGovId> {
  await assertGovIdAccess(params.supabase, params.businessId);

  const countryCode = params.countryCode.trim().toUpperCase();
  const idType = params.idType.trim().toUpperCase();

  const { data: row, error: fetchErr } = await params.supabase
    .from(PAYROLL_TABLES.employeeGovernmentIds)
    .select("ciphertext, key_id, masked_last4, country_code, id_type")
    .eq("business_id", params.businessId)
    .eq("employee_id", params.employeeId)
    .eq("country_code", countryCode)
    .eq("id_type", idType)
    .maybeSingle();

  if (fetchErr || !row) {
    throw new Error("Government ID record not found.");
  }

  // Mandatory audit log BEFORE decryption; abort immediately if audit logging fails.
  const { error: auditErr } = await params.supabase.rpc("log_gov_id_reveal", {
    _business_id: params.businessId,
    _employee_id: params.employeeId,
    _id_type: idType,
  });
  if (auditErr) {
    throw new Error(`Reveal aborted because audit logging failed: ${auditErr.message}`);
  }

  const plaintext = decryptGovernmentId(
    { ciphertext: String(row.ciphertext), keyId: String(row.key_id) },
    { businessId: params.businessId, employeeId: params.employeeId, idType },
    params.keyRing,
  );

  return {
    countryCode: String(row.country_code),
    idType: String(row.id_type),
    plaintext,
    maskedLast4: String(row.masked_last4),
    autoMaskAfterMs: REVEAL_AUTO_MASK_MS,
  };
}
