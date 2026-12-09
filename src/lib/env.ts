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

/** True when Supabase client credentials are configured (excluding template placeholders). */
export function hasConfiguredSupabaseEnv(): boolean {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const url =
    readConfiguredEnv(metaEnv?.VITE_SUPABASE_URL) ||
    readConfiguredEnv(typeof process !== "undefined" ? process.env.SUPABASE_URL : undefined);
  const key =
    readConfiguredEnv(metaEnv?.VITE_SUPABASE_PUBLISHABLE_KEY) ||
    readConfiguredEnv(
      typeof process !== "undefined" ? process.env.SUPABASE_PUBLISHABLE_KEY : undefined,
    );
  return Boolean(url && key);
}
