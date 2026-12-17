export const STAFF_PIN_MIN_LENGTH = 4;
export const STAFF_PIN_MAX_LENGTH = 6;
export const STAFF_PIN_MAX_FAILED_ATTEMPTS = 5;
export const STAFF_PIN_LOCKOUT_MS = 15 * 60 * 1000;
export const STAFF_PIN_FALLBACK_EXTRA_KEY = "staff_pin_credentials_v2";

export function isMissingStaffPinBackendError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = String((error as { code?: unknown }).code ?? "");
  const message = String((error as { message?: unknown }).message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "42883" ||
    code === "PGRST202" ||
    code === "PGRST205" ||
    message.includes("does not exist") ||
    message.includes("could not find the function") ||
    message.includes("schema cache")
  );
}

export type StaffRoleLabel = "Owner" | "Manager" | "Cashier" | "Stock person" | "Regular";

export interface ActivePosCashier {
  employeeId: string | null;
  name: string;
  role: StaffRoleLabel;
  switchedAt: string;
}

export interface StaffPinVerifyResult {
  verified: boolean;
  employeeId?: string;
  fullName?: string;
  role?: StaffRoleLabel;
  position?: string;
  message?: string;
}

export interface PreviewStaffPinCredential {
  employeeId: string;
  pinDigest: string;
  updatedAt: string;
}

export interface PreviewStaffPinAttempt {
  failedAttempts: number;
  lockedUntil: string | null;
}

/** Strips any non-digit characters and caps length at STAFF_PIN_MAX_LENGTH (6). */
export function sanitizeStaffPinInput(raw: string): string {
  return String(raw ?? "")
    .replace(/\D/g, "")
    .slice(0, STAFF_PIN_MAX_LENGTH);
}

/** Validates a staff PIN (4-6 numeric digits). Returns null when valid, or an error string. */
export function validateStaffPin(pin: string, options?: { required?: boolean }): string | null {
  const clean = String(pin ?? "").trim();
  if (!clean) {
    return options?.required ? "Please enter a 4 to 6 digit PIN." : null;
  }
  if (!/^\d{4,6}$/.test(clean)) {
    return `PIN must be ${STAFF_PIN_MIN_LENGTH} to ${STAFF_PIN_MAX_LENGTH} digits.`;
  }
  return null;
}

export function normalizeStaffRole(position: string | null | undefined): StaffRoleLabel {
  const pos = String(position ?? "").toLowerCase();
  if (pos.includes("owner")) return "Owner";
  if (pos.includes("manager") || pos.includes("admin") || pos.includes("supervisor")) {
    return "Manager";
  }
  if (pos.includes("stock") || pos.includes("warehouse") || pos.includes("inventory")) {
    return "Stock person";
  }
  if (pos.includes("regular")) {
    return "Regular";
  }
  return "Cashier";
}

export function isManagerOrOwnerStaffRole(role: string | null | undefined): boolean {
  const normalized = String(role ?? "")
    .trim()
    .toLowerCase();
  return normalized === "owner" || normalized === "manager" || normalized === "admin";
}

/** Generates a random 4-digit (or specified length) numeric PIN avoiding obvious sequences. */
export function generateRandomStaffPin(length = 4): string {
  const clampedLen = Math.min(STAFF_PIN_MAX_LENGTH, Math.max(STAFF_PIN_MIN_LENGTH, length));
  for (let attempt = 0; attempt < 25; attempt++) {
    let digits = "";
    for (let i = 0; i < clampedLen; i++) {
      digits += String(Math.floor(Math.random() * 10));
    }
    const allSame = /^(\d)\1+$/.test(digits);
    const sequential = "01234567890".includes(digits) || "98765432109".includes(digits);
    if (!allSame && !sequential) return digits;
  }
  return "4827";
}

// Synchronous pure-TS SHA-256 for salted preview PIN digests without requiring crypto.subtle or plaintext storage.
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256Hex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Int32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getInt32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => (n >>> 0).toString(16).padStart(8, "0"))
    .join("");
}

export function hashPreviewStaffPin(businessId: string, pin: string): string {
  return sha256Hex(`daraven-staff-pin:${businessId}:${pin}`);
}

export function upsertPreviewStaffPinCredential(args: {
  businessId: string;
  employeeId: string;
  pin: string | null | undefined;
  credentials: PreviewStaffPinCredential[];
}): PreviewStaffPinCredential[] {
  const cleanPin = String(args.pin ?? "").trim();
  const filtered = args.credentials.filter((c) => c.employeeId !== args.employeeId);
  if (!cleanPin) {
    return filtered;
  }
  const validationErr = validateStaffPin(cleanPin, { required: true });
  if (validationErr) {
    throw new Error(validationErr);
  }
  const digest = hashPreviewStaffPin(args.businessId, cleanPin);
  const duplicate = filtered.find((c) => c.pinDigest === digest);
  if (duplicate) {
    throw new Error("This PIN is already assigned to another staff member.");
  }
  return [
    ...filtered,
    {
      employeeId: args.employeeId,
      pinDigest: digest,
      updatedAt: new Date().toISOString(),
    },
  ];
}

export function verifyPreviewStaffPinCredential(args: {
  businessId: string;
  pin: string;
  staff: ReadonlyArray<{ id: string; name: string; role: StaffRoleLabel }>;
  credentials: ReadonlyArray<PreviewStaffPinCredential>;
  attempt?: PreviewStaffPinAttempt | null;
  requiredRoles?: ReadonlyArray<string> | null;
  employeeId?: string | null;
  nowMs?: number;
}): {
  result: StaffPinVerifyResult;
  nextAttempt: PreviewStaffPinAttempt;
} {
  const nowMs = args.nowMs ?? Date.now();
  const curAttempt: PreviewStaffPinAttempt = args.attempt ?? {
    failedAttempts: 0,
    lockedUntil: null,
  };

  if (curAttempt.lockedUntil) {
    const lockedMs = Date.parse(curAttempt.lockedUntil);
    if (Number.isFinite(lockedMs) && lockedMs > nowMs) {
      return {
        result: {
          verified: false,
          message: "PIN attempts are temporarily locked. Try again in a few minutes.",
        },
        nextAttempt: curAttempt,
      };
    }
  }

  const cleanPin = String(args.pin ?? "").trim();
  const validationErr = validateStaffPin(cleanPin, { required: true });
  if (validationErr) {
    return {
      result: { verified: false, message: validationErr },
      nextAttempt: curAttempt,
    };
  }

  const digest = hashPreviewStaffPin(args.businessId, cleanPin);
  const matchedCred = args.credentials.find(
    (c) => c.pinDigest === digest && (!args.employeeId || c.employeeId === args.employeeId),
  );
  const matchedStaff = matchedCred
    ? args.staff.find((s) => s.id === matchedCred.employeeId)
    : undefined;

  if (!matchedCred || !matchedStaff) {
    const failed = curAttempt.failedAttempts + 1;
    const lockedUntil =
      failed >= STAFF_PIN_MAX_FAILED_ATTEMPTS
        ? new Date(nowMs + STAFF_PIN_LOCKOUT_MS).toISOString()
        : null;
    return {
      result: {
        verified: false,
        message: lockedUntil
          ? "Too many incorrect PINs. Locked for 15 minutes."
          : args.employeeId
            ? "Incorrect PIN for this staff member."
            : "Invalid staff PIN.",
      },
      nextAttempt: {
        failedAttempts: lockedUntil ? 0 : failed,
        lockedUntil,
      },
    };
  }

  if (args.requiredRoles && args.requiredRoles.length > 0) {
    const allowed = new Set(args.requiredRoles.map((r) => r.trim().toLowerCase()));
    if (!allowed.has(matchedStaff.role.toLowerCase())) {
      return {
        result: {
          verified: false,
          employeeId: matchedStaff.id,
          fullName: matchedStaff.name,
          role: matchedStaff.role,
          message: "A Manager or Owner PIN is required for this approval.",
        },
        nextAttempt: { failedAttempts: 0, lockedUntil: null },
      };
    }
  }

  return {
    result: {
      verified: true,
      employeeId: matchedStaff.id,
      fullName: matchedStaff.name,
      role: matchedStaff.role,
      position: matchedStaff.role,
    },
    nextAttempt: { failedAttempts: 0, lockedUntil: null },
  };
}

const ACTIVE_CASHIER_KEY_PREFIX = "daraven-active-pos-cashier:";

export function loadActivePosCashier(
  businessId: string | null | undefined,
): ActivePosCashier | null {
  if (!businessId || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${ACTIVE_CASHIER_KEY_PREFIX}${businessId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActivePosCashier> | null;
    if (!parsed || typeof parsed.name !== "string" || !parsed.name.trim()) return null;
    return {
      employeeId: typeof parsed.employeeId === "string" ? parsed.employeeId : null,
      name: parsed.name.trim(),
      role: normalizeStaffRole(parsed.role),
      switchedAt:
        typeof parsed.switchedAt === "string" ? parsed.switchedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveActivePosCashier(
  businessId: string | null | undefined,
  cashier: ActivePosCashier | null,
): void {
  if (!businessId || typeof window === "undefined") return;
  try {
    const key = `${ACTIVE_CASHIER_KEY_PREFIX}${businessId}`;
    if (!cashier) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(cashier));
    }
  } catch {
    // ignore storage errors
  }
}

export function appendCashierToSaleNotes(
  baseNotes: string | null | undefined,
  cashierName: string | null | undefined,
): string | null {
  const cleanCashier = String(cashierName ?? "")
    .replace(/[\r\n\]]+/g, " ")
    .trim();
  const base = String(baseNotes ?? "").trim();
  if (!cleanCashier) return base || null;
  const line = `[Cashier: ${cleanCashier}]`;
  return base ? `${base}\n${line}` : line;
}

export function extractCashierFromSaleNotes(notes: string | null | undefined): string | undefined {
  if (!notes || !notes.trim()) return undefined;
  for (const rawLine of notes.split(/\r?\n/)) {
    const match = rawLine.trim().match(/^\[Cashier:\s*([^\]]+)\]$/i);
    if (match?.[1]?.trim()) {
      return match[1].trim();
    }
  }
  return undefined;
}
