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
