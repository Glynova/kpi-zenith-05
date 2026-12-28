import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import { readConfiguredEnv } from "@/lib/env";

/**
 * Server-only AES-256-GCM encryption helper for employee government IDs
 * (and legal-entity tax IDs).
 *
 * Security invariants:
 * - Never import this module into browser/client bundles.
 * - Uses versioned key IDs (`PAYROLL_ID_ACTIVE_KEY_ID` + `PAYROLL_ID_ENCRYPTION_KEYS`),
 *   falling back automatically to a deterministic HKDF-SHA256 key (`auto-srk-v1`)
 *   derived from server-only `SUPABASE_SERVICE_ROLE_KEY` when explicit keys are unset.
 * - Keeps `auto-srk-v1` loaded whenever `SUPABASE_SERVICE_ROLE_KEY` is present so rows
 *   saved before adding dedicated keys remain decryptable seamlessly.
 * - Binds every ciphertext to its owning row via AAD:
 *     `${businessId}|${employeeId}|${idType}`
 *   so moving ciphertext across tenants, employees, or ID types fails authentication.
 * - Plaintext government IDs must never be logged or written to audit_logs; UI displays
 *   `masked_last4` only.
 */

export const AUTO_DERIVED_KEY_ID = "auto-srk-v1";
const AUTO_KEY_SALT = "daraven:payroll-gov-ids:salt:v1";
const AUTO_KEY_INFO = "daraven:payroll-gov-ids:key:v1";

export type GovernmentIdAadContext = {
  businessId: string;
  employeeId: string;
  idType: string;
};

export type EncryptedGovernmentIdPayload = {
  /** Base64-encoded `iv(12) || authTag(16) || ciphertext` */
  ciphertext: string;
  /** Versioned key identifier used to encrypt this payload */
  keyId: string;
  /** Masked display string exposing at most the last 4 alphanumeric characters */
  maskedLast4: string;
};

export type PayrollKeyRing = {
  activeKeyId: string;
  keys: ReadonlyMap<string, Buffer>;
};

const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const REQUIRED_KEY_BYTES = 32;

function decodeKeyMaterial(raw: string, keyId: string): Buffer {
  const clean = raw.trim();
  if (!clean) {
    throw new Error(`Encryption key "${keyId}" is empty.`);
  }
  const buf = /^[0-9a-fA-F]{64}$/.test(clean)
    ? Buffer.from(clean, "hex")
    : Buffer.from(clean, "base64");
  if (buf.length !== REQUIRED_KEY_BYTES) {
    throw new Error(
      `Encryption key "${keyId}" must decode to ${REQUIRED_KEY_BYTES} bytes (got ${buf.length}).`,
    );
  }
  return buf;
}

function deriveKeyFromServiceRole(env: NodeJS.ProcessEnv): Buffer | null {
  const secret = readConfiguredEnv(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!secret) return null;
  const derived = hkdfSync(
    "sha256",
    Buffer.from(secret, "utf8"),
    Buffer.from(AUTO_KEY_SALT, "utf8"),
    Buffer.from(AUTO_KEY_INFO, "utf8"),
    REQUIRED_KEY_BYTES,
  );
  return Buffer.from(derived);
}

/**
 * Loads the versioned AES-256-GCM keyring from server-side environment variables:
 *   PAYROLL_ID_ACTIVE_KEY_ID="v2"
 *   PAYROLL_ID_ENCRYPTION_KEYS='{"v1":"<base64-or-hex-32b>","v2":"<base64-or-hex-32b>"}'
 *
 * When neither explicit variable is set, automatically derives a deterministic 32-byte key
 * (`auto-srk-v1`) from server-only `SUPABASE_SERVICE_ROLE_KEY` via HKDF-SHA256.
 * When explicit keys are added later, `auto-srk-v1` stays in the keyring so existing rows
 * remain readable seamlessly.
 */
export function loadPayrollKeyRingFromEnv(env: NodeJS.ProcessEnv = process.env): PayrollKeyRing {
  const activeKeyId = (env.PAYROLL_ID_ACTIVE_KEY_ID ?? "").trim();
  const rawJson = (env.PAYROLL_ID_ENCRYPTION_KEYS ?? "").trim();
  const autoKey = deriveKeyFromServiceRole(env);

  if (!activeKeyId && !rawJson) {
    if (autoKey) {
      return {
        activeKeyId: AUTO_DERIVED_KEY_ID,
        keys: new Map([[AUTO_DERIVED_KEY_ID, autoKey]]),
      };
    }
    throw new Error(
      "No server encryption secret is available. Ensure SUPABASE_SERVICE_ROLE_KEY or dedicated PAYROLL_ID_ACTIVE_KEY_ID and PAYROLL_ID_ENCRYPTION_KEYS are set.",
    );
  }

  if (!activeKeyId) {
    throw new Error("Missing PAYROLL_ID_ACTIVE_KEY_ID environment variable.");
  }
  if (!rawJson) {
    throw new Error("Missing PAYROLL_ID_ENCRYPTION_KEYS environment variable.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("PAYROLL_ID_ENCRYPTION_KEYS must be valid JSON mapping keyId -> 32-byte key.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("PAYROLL_ID_ENCRYPTION_KEYS must be a JSON object.");
  }

  const keys = new Map<string, Buffer>();
  for (const [keyId, value] of Object.entries(parsed as Record<string, unknown>)) {
    const cleanId = keyId.trim();
    if (!cleanId || typeof value !== "string") {
      throw new Error(`Invalid keyring entry for key "${keyId}".`);
    }
    keys.set(cleanId, decodeKeyMaterial(value, cleanId));
  }

  if (!keys.has(activeKeyId)) {
    throw new Error(
      `PAYROLL_ID_ACTIVE_KEY_ID "${activeKeyId}" is not present in PAYROLL_ID_ENCRYPTION_KEYS.`,
    );
  }

  if (autoKey && !keys.has(AUTO_DERIVED_KEY_ID)) {
    keys.set(AUTO_DERIVED_KEY_ID, autoKey);
  }

  return { activeKeyId, keys };
}

export type PayrollEncryptionKeyStatus = {
  configured: boolean;
  message: string | null;
};

/**
 * Safe readiness check for server-side government ID encryption.
 * Returns only configuration status and a non-secret message — never key material.
 */
export function getPayrollEncryptionKeyStatus(
  env: NodeJS.ProcessEnv = process.env,
): PayrollEncryptionKeyStatus {
  try {
    loadPayrollKeyRingFromEnv(env);
    return { configured: true, message: null };
  } catch (err) {
    const raw = err instanceof Error ? err.message : "Encryption keys are not configured.";
    return { configured: false, message: raw };
  }
}

export function buildGovernmentIdAad(ctx: GovernmentIdAadContext): Buffer {
  const businessId = ctx.businessId.trim();
  const employeeId = ctx.employeeId.trim();
  const idType = ctx.idType.trim();
  if (!businessId || !employeeId || !idType) {
    throw new Error("AAD context requires non-empty businessId, employeeId, and idType.");
  }
  return Buffer.from(`${businessId}|${employeeId}|${idType}`, "utf8");
}

/**
 * Returns a UI-safe masked value showing at most the last 4 alphanumeric characters
 * (e.g., `"123-456-789-000"` -> `"••••0000"` / `"••••9000"`).
 */
export function maskGovernmentId(plaintext: string): string {
  const alnum = plaintext.replace(/[^a-zA-Z0-9]/g, "");
  if (!alnum) return "••••";
  if (alnum.length <= 4) {
    return `${"•".repeat(Math.max(2, alnum.length))}${alnum.slice(-1)}`;
  }
  return `••••${alnum.slice(-4)}`;
}

export function encryptGovernmentId(
  plaintext: string,
  aadContext: GovernmentIdAadContext,
  keyRing: PayrollKeyRing = loadPayrollKeyRingFromEnv(),
): EncryptedGovernmentIdPayload {
  const cleanValue = plaintext.trim();
  if (!cleanValue) {
    throw new Error("Cannot encrypt an empty government ID value.");
  }
  const key = keyRing.keys.get(keyRing.activeKeyId);
  if (!key) {
    throw new Error(`Active encryption key "${keyRing.activeKeyId}" not found in keyring.`);
  }

  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(buildGovernmentIdAad(aadContext));

  const encrypted = Buffer.concat([cipher.update(cleanValue, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const packed = Buffer.concat([iv, authTag, encrypted]);

  return {
    ciphertext: packed.toString("base64"),
    keyId: keyRing.activeKeyId,
    maskedLast4: maskGovernmentId(cleanValue),
  };
}

export function decryptGovernmentId(
  payload: { ciphertext: string; keyId: string },
  aadContext: GovernmentIdAadContext,
  keyRing: PayrollKeyRing = loadPayrollKeyRingFromEnv(),
): string {
  const key = keyRing.keys.get(payload.keyId);
  if (!key) {
    throw new Error(`Decryption key "${payload.keyId}" not found in keyring.`);
  }
  const packed = Buffer.from(payload.ciphertext, "base64");
  if (packed.length <= IV_LENGTH_BYTES + AUTH_TAG_LENGTH_BYTES) {
    throw new Error("Ciphertext payload is truncated or malformed.");
  }

  const iv = packed.subarray(0, IV_LENGTH_BYTES);
  const authTag = packed.subarray(IV_LENGTH_BYTES, IV_LENGTH_BYTES + AUTH_TAG_LENGTH_BYTES);
  const data = packed.subarray(IV_LENGTH_BYTES + AUTH_TAG_LENGTH_BYTES);

  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(buildGovernmentIdAad(aadContext));
  decipher.setAuthTag(authTag);

  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

/**
 * Re-encrypts an existing payload under the keyring's currently active key version.
 */
export function rotateGovernmentIdCiphertext(
  payload: { ciphertext: string; keyId: string },
  aadContext: GovernmentIdAadContext,
  keyRing: PayrollKeyRing,
): EncryptedGovernmentIdPayload {
  const plaintext = decryptGovernmentId(payload, aadContext, keyRing);
  return encryptGovernmentId(plaintext, aadContext, keyRing);
}
