const PLACEHOLDER_MARKERS = [
  "your-project-id",
  "your_project_id",
  "placeholder",
  "changeme",
  "replace_me",
  "example.invalid",
];

/** Returns true when an environment value is non-empty and not a known template placeholder. */
export function isConfiguredEnvValue(value: string | null | undefined): value is string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return !PLACEHOLDER_MARKERS.some((marker) => lower.includes(marker));
}

/** Returns the trimmed value when genuinely configured, otherwise null. */
export function readConfiguredEnv(value: string | null | undefined): string | null {
  return isConfiguredEnvValue(value) ? value.trim() : null;
}

/** Reads a configured server environment variable via process.env, rejecting placeholders. */
export function readServerEnv(name: string): string | null {
  if (typeof process === "undefined") return null;
  return readConfiguredEnv(process.env[name]);
}

/** Reads a public configuration string with a deterministic fallback. */
export function readPublicConfig(value: string | null | undefined, fallback: string): string {
  return readConfiguredEnv(value) ?? fallback;
}

/** Reads a server Supabase config bundle, falling back from SUPABASE_* to VITE_SUPABASE_* public keys. */
export function readServerSupabaseEnv(): {
  url: string | null;
  publishableKey: string | null;
  serviceRoleKey: string | null;
} {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const url =
    readServerEnv("SUPABASE_URL") ??
    readServerEnv("VITE_SUPABASE_URL") ??
    readConfiguredEnv(metaEnv?.VITE_SUPABASE_URL);
  const publishableKey =
    readServerEnv("SUPABASE_PUBLISHABLE_KEY") ??
    readServerEnv("VITE_SUPABASE_PUBLISHABLE_KEY") ??
    readConfiguredEnv(metaEnv?.VITE_SUPABASE_PUBLISHABLE_KEY);
  const serviceRoleKey = readServerEnv("SUPABASE_SERVICE_ROLE_KEY");
  return { url, publishableKey, serviceRoleKey };
}

/** True when Supabase client credentials are configured (excluding template placeholders). */
export function hasConfiguredSupabaseEnv(): boolean {
  const { url, publishableKey } = readServerSupabaseEnv();
  return Boolean(url && publishableKey);
}

export type SupabaseServiceRoleKeyKind =
  "opaque_secret" | "legacy_jwt" | "publishable_mistake" | "unknown" | "missing";

function decodeJwtRole(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    let decoded = "";
    if (typeof Buffer !== "undefined") {
      decoded = Buffer.from(padded, "base64").toString("utf8");
    } else if (typeof atob === "function") {
      decoded = atob(padded);
    } else {
      return null;
    }
    const payload = JSON.parse(decoded) as { role?: unknown };
    return typeof payload?.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

/**
 * Classifies a configured SUPABASE_SERVICE_ROLE_KEY without exposing its value.
 * Detects opaque secret keys (sb_secret_*), legacy service_role JWTs, and common
 * mistakes such as pasting a publishable or anon key into the server secret slot.
 */
export function classifySupabaseServiceRoleKey(
  value: string | null | undefined,
): SupabaseServiceRoleKeyKind {
  const clean = readConfiguredEnv(value);
  if (!clean) return "missing";
  if (clean.startsWith("sb_secret_")) return "opaque_secret";
  if (clean.startsWith("sb_publishable_")) return "publishable_mistake";
  const jwtRole = decodeJwtRole(clean);
  if (jwtRole === "service_role") return "legacy_jwt";
  if (jwtRole === "anon") return "publishable_mistake";
  return "unknown";
}

/** Expected Supabase project reference owning auth and application data. */
export const EXPECTED_SUPABASE_PROJECT_ID = "pjbnnblwmwnijfhgqyeq";

/** Extracts the project reference subdomain from a standard Supabase HTTPS URL. */
export function extractSupabaseProjectId(rawUrl: string | null | undefined): string | null {
  const clean = readConfiguredEnv(rawUrl);
  if (!clean) return null;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const match = parsed.hostname.toLowerCase().match(/^([a-z0-9-]+)\.supabase\.co$/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Reads the configured Supabase origin strictly from environment secrets (never a hardcoded URL). */
export function readConfiguredSupabaseOrigin(
  env?: Record<string, string | undefined>,
): string | null {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const raw = env
    ? (readConfiguredEnv(env.VITE_SUPABASE_URL) ?? readConfiguredEnv(env.SUPABASE_URL))
    : (readConfiguredEnv(metaEnv?.VITE_SUPABASE_URL) ??
      readServerEnv("VITE_SUPABASE_URL") ??
      readServerEnv("SUPABASE_URL"));
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.origin.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export type SupabaseProjectCheck = {
  configured: boolean;
  origin: string | null;
  projectId: string | null;
  expectedProjectId: string;
  matchesExpected: boolean;
  mismatch: boolean;
};

/** Evaluates whether the active environment secrets target the expected Supabase project. */
export function getSupabaseProjectCheck(
  env?: Record<string, string | undefined>,
): SupabaseProjectCheck {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const origin = readConfiguredSupabaseOrigin(env);
  const publishableKey = env
    ? (readConfiguredEnv(env.VITE_SUPABASE_PUBLISHABLE_KEY) ??
      readConfiguredEnv(env.SUPABASE_PUBLISHABLE_KEY))
    : (readConfiguredEnv(metaEnv?.VITE_SUPABASE_PUBLISHABLE_KEY) ??
      readServerEnv("VITE_SUPABASE_PUBLISHABLE_KEY") ??
      readServerEnv("SUPABASE_PUBLISHABLE_KEY"));
  const configured = Boolean(origin && publishableKey);
  const explicitProjectId = env
    ? (readConfiguredEnv(env.VITE_SUPABASE_PROJECT_ID) ??
      readConfiguredEnv(env.SUPABASE_PROJECT_ID))
    : (readConfiguredEnv(metaEnv?.VITE_SUPABASE_PROJECT_ID) ??
      readServerEnv("VITE_SUPABASE_PROJECT_ID") ??
      readServerEnv("SUPABASE_PROJECT_ID"));
  const projectId = extractSupabaseProjectId(origin) ?? explicitProjectId?.toLowerCase() ?? null;
  const matchesExpected = projectId === EXPECTED_SUPABASE_PROJECT_ID;
  const mismatch = Boolean(origin && projectId !== EXPECTED_SUPABASE_PROJECT_ID);
  return {
    configured,
    origin,
    projectId,
    expectedProjectId: EXPECTED_SUPABASE_PROJECT_ID,
    matchesExpected,
    mismatch,
  };
}
