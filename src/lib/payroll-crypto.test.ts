import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  AUTO_DERIVED_KEY_ID,
  decryptGovernmentId,
  encryptGovernmentId,
  getPayrollEncryptionKeyStatus,
  loadPayrollKeyRingFromEnv,
  maskGovernmentId,
  rotateGovernmentIdCiphertext,
  type PayrollKeyRing,
} from "@/lib/payroll-crypto.server";

function makeKeyRing(activeKeyId: string, keyIds: string[]): PayrollKeyRing {
  const keys = new Map<string, Buffer>();
  for (const id of keyIds) {
    keys.set(id, randomBytes(32));
  }
  return { activeKeyId, keys };
}

describe("payroll-crypto.server (AES-256-GCM with versioned keys & AAD)", () => {
  const aad = {
    businessId: "11111111-1111-1111-1111-111111111111",
    employeeId: "22222222-2222-2222-2222-222222222222",
    idType: "sss",
  };

  it("encrypts and decrypts government IDs round-trip with masked last4", () => {
    const ring = makeKeyRing("v1", ["v1"]);
    const encrypted = encryptGovernmentId("34-1234567-8", aad, ring);

    expect(encrypted.keyId).toBe("v1");
    expect(encrypted.maskedLast4).toBe("••••5678");
    expect(encrypted.ciphertext).not.toContain("1234567");
    expect(decryptGovernmentId(encrypted, aad, ring)).toBe("34-1234567-8");
  });

  it("produces unique ciphertexts for identical plaintexts (random IV)", () => {
    const ring = makeKeyRing("v1", ["v1"]);
    const a = encryptGovernmentId("123-456-789-000", aad, ring);
    const b = encryptGovernmentId("123-456-789-000", aad, ring);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it("rejects ciphertext moved to another business, employee, or id_type (AAD binding)", () => {
    const ring = makeKeyRing("v1", ["v1"]);
    const encrypted = encryptGovernmentId("12-345678901-2", aad, ring);

    expect(() =>
      decryptGovernmentId(
        encrypted,
        { ...aad, businessId: "99999999-9999-9999-9999-999999999999" },
        ring,
      ),
    ).toThrow();

    expect(() =>
      decryptGovernmentId(
        encrypted,
        { ...aad, employeeId: "88888888-8888-8888-8888-888888888888" },
        ring,
      ),
    ).toThrow();

    expect(() => decryptGovernmentId(encrypted, { ...aad, idType: "tin" }, ring)).toThrow();
  });

  it("detects tampered ciphertext bytes", () => {
    const ring = makeKeyRing("v1", ["v1"]);
    const encrypted = encryptGovernmentId("0123-4567-8901", aad, ring);
    const buf = Buffer.from(encrypted.ciphertext, "base64");
    buf[buf.length - 1] = buf[buf.length - 1]! ^ 0xff;
    expect(() =>
      decryptGovernmentId({ ...encrypted, ciphertext: buf.toString("base64") }, aad, ring),
    ).toThrow();
  });

  it("supports zero-downtime key rotation (decrypt v1, re-encrypt v2)", () => {
    const ringV1 = makeKeyRing("v1", ["v1"]);
    const v1Key = ringV1.keys.get("v1")!;
    const v2Key = randomBytes(32);

    const encryptedV1 = encryptGovernmentId("33-9876543-2", aad, ringV1);
    expect(encryptedV1.keyId).toBe("v1");

    const ringV2: PayrollKeyRing = {
      activeKeyId: "v2",
      keys: new Map([
        ["v1", v1Key],
        ["v2", v2Key],
      ]),
    };

    expect(decryptGovernmentId(encryptedV1, aad, ringV2)).toBe("33-9876543-2");
    const rotated = rotateGovernmentIdCiphertext(encryptedV1, aad, ringV2);
    expect(rotated.keyId).toBe("v2");
    expect(rotated.maskedLast4).toBe("••••5432");
    expect(decryptGovernmentId(rotated, aad, ringV2)).toBe("33-9876543-2");

    // Once v1 is retired, v2 continues working cleanly
    const ringV2Only: PayrollKeyRing = { activeKeyId: "v2", keys: new Map([["v2", v2Key]]) };
    expect(decryptGovernmentId(rotated, aad, ringV2Only)).toBe("33-9876543-2");
    expect(() => decryptGovernmentId(encryptedV1, aad, ringV2Only)).toThrow();
  });

  it("loads keyring from env JSON (hex and base64) and validates active key", () => {
    const k1 = randomBytes(32).toString("base64");
    const k2 = randomBytes(32).toString("hex");
    const ring = loadPayrollKeyRingFromEnv({
      PAYROLL_ID_ACTIVE_KEY_ID: "v2",
      PAYROLL_ID_ENCRYPTION_KEYS: JSON.stringify({ v1: k1, v2: k2 }),
    });
    expect(ring.activeKeyId).toBe("v2");
    expect(ring.keys.size).toBe(2);

    expect(() =>
      loadPayrollKeyRingFromEnv({
        PAYROLL_ID_ACTIVE_KEY_ID: "v3",
        PAYROLL_ID_ENCRYPTION_KEYS: JSON.stringify({ v1: k1 }),
      }),
    ).toThrow(/not present/);
  });

  it("masks short and empty values safely", () => {
    expect(maskGovernmentId("1234-5678-9012")).toBe("••••9012");
    expect(maskGovernmentId("123")).toBe("•••3");
    expect(maskGovernmentId("---")).toBe("••••");
  });

  it("reports encryption key readiness safely without exposing secret material", () => {
    const noSecret = getPayrollEncryptionKeyStatus({});
    expect(noSecret.configured).toBe(false);
    expect(noSecret.message).toContain("No server encryption secret");

    const placeholderSecret = getPayrollEncryptionKeyStatus({
      SUPABASE_SERVICE_ROLE_KEY: "your-project-id-placeholder",
    });
    expect(placeholderSecret.configured).toBe(false);

    const missingKeys = getPayrollEncryptionKeyStatus({ PAYROLL_ID_ACTIVE_KEY_ID: "v1" });
    expect(missingKeys.configured).toBe(false);
    expect(missingKeys.message).toContain("PAYROLL_ID_ENCRYPTION_KEYS");

    const secret = randomBytes(32).toString("base64");
    const badJson = getPayrollEncryptionKeyStatus({
      PAYROLL_ID_ACTIVE_KEY_ID: "v1",
      PAYROLL_ID_ENCRYPTION_KEYS: "{not-json",
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_runtime_key_for_test",
    });
    expect(badJson.configured).toBe(false);
    expect(badJson.message).toContain("valid JSON");

    const mismatch = getPayrollEncryptionKeyStatus({
      PAYROLL_ID_ACTIVE_KEY_ID: "v2",
      PAYROLL_ID_ENCRYPTION_KEYS: JSON.stringify({ v1: secret }),
    });
    expect(mismatch.configured).toBe(false);
    expect(mismatch.message).not.toContain(secret);

    const ready = getPayrollEncryptionKeyStatus({
      PAYROLL_ID_ACTIVE_KEY_ID: "v1",
      PAYROLL_ID_ENCRYPTION_KEYS: JSON.stringify({ v1: secret }),
    });
    expect(ready).toEqual({ configured: true, message: null });

    const autoReady = getPayrollEncryptionKeyStatus({
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_runtime_key_for_test",
    });
    expect(autoReady).toEqual({ configured: true, message: null });
  });

  it("auto-derives a deterministic key from SUPABASE_SERVICE_ROLE_KEY and keeps old rows readable after adding dedicated keys", () => {
    const serviceSecret = "sb_secret_test_value_for_hkdf_derivation_123456";
    const autoRingA = loadPayrollKeyRingFromEnv({ SUPABASE_SERVICE_ROLE_KEY: serviceSecret });
    const autoRingB = loadPayrollKeyRingFromEnv({ SUPABASE_SERVICE_ROLE_KEY: serviceSecret });

    expect(autoRingA.activeKeyId).toBe(AUTO_DERIVED_KEY_ID);
    expect(autoRingA.keys.get(AUTO_DERIVED_KEY_ID)).toEqual(
      autoRingB.keys.get(AUTO_DERIVED_KEY_ID),
    );
    expect(autoRingA.keys.get(AUTO_DERIVED_KEY_ID)?.equals(Buffer.from(serviceSecret))).toBe(false);

    const encryptedAuto = encryptGovernmentId("12-3456789-0", aad, autoRingA);
    expect(encryptedAuto.keyId).toBe(AUTO_DERIVED_KEY_ID);
    expect(encryptedAuto.maskedLast4).toBe("••••7890");
    expect(decryptGovernmentId(encryptedAuto, aad, autoRingB)).toBe("12-3456789-0");

    // Adding dedicated payroll keys later: new writes use v1, old auto-srk-v1 rows remain decryptable.
    const dedicatedV1 = randomBytes(32).toString("base64");
    const upgradedRing = loadPayrollKeyRingFromEnv({
      SUPABASE_SERVICE_ROLE_KEY: serviceSecret,
      PAYROLL_ID_ACTIVE_KEY_ID: "v1",
      PAYROLL_ID_ENCRYPTION_KEYS: JSON.stringify({ v1: dedicatedV1 }),
    });

    expect(upgradedRing.activeKeyId).toBe("v1");
    expect(decryptGovernmentId(encryptedAuto, aad, upgradedRing)).toBe("12-3456789-0");

    const rotated = rotateGovernmentIdCiphertext(encryptedAuto, aad, upgradedRing);
    expect(rotated.keyId).toBe("v1");
    expect(decryptGovernmentId(rotated, aad, upgradedRing)).toBe("12-3456789-0");
  });
});
