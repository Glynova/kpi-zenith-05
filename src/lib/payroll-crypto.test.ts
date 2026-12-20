import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  decryptGovernmentId,
  encryptGovernmentId,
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
});
