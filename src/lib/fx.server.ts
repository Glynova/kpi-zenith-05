import { DEFAULT_USD_TO_PHP_FALLBACK } from "@/lib/billing";
import { readServerEnv } from "@/lib/env";

export type FxRateResult = {
  rate: number;
  source: "env" | "live" | "cache" | "fallback";
  fetchedAt: string;
};

const CACHE_TTL_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3500;

let cachedRate: { rate: number; fetchedAtMs: number; fetchedAtIso: string } | null = null;

function parsePositiveRate(raw: unknown): number | null {
  const n = typeof raw === "string" ? Number(raw.trim()) : typeof raw === "number" ? raw : NaN;
  if (!Number.isFinite(n) || n <= 1 || n > 1000) return null;
  return Math.round(n * 10000) / 10000;
}

async function fetchJsonWithTimeout(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveUsdToPhp(): Promise<number | null> {
  // Primary keyless FX endpoint
  const primary = (await fetchJsonWithTimeout("https://open.er-api.com/v6/latest/USD")) as {
    result?: string;
    rates?: { PHP?: unknown };
  } | null;
  const primaryRate = primary?.result === "success" ? parsePositiveRate(primary.rates?.PHP) : null;
  if (primaryRate) return primaryRate;

  // Secondary ECB/Frankfurter endpoint
  const secondary = (await fetchJsonWithTimeout(
    "https://api.frankfurter.dev/v1/latest?base=USD&symbols=PHP",
  )) as { rates?: { PHP?: unknown } } | null;
  const secondaryRate = parsePositiveRate(secondary?.rates?.PHP);
  if (secondaryRate) return secondaryRate;

  return null;
}

/**
 * Authoritative USD -> PHP exchange rate resolver for display and PayMongo/QR Ph checkout.
 * Priority:
 *  1. Explicit `USD_TO_PHP_RATE` env override when configured
 *  2. In-memory 15-minute FX cache
 *  3. Live forex rate (skipped in Vitest when not mocked unless network allowed)
 *  4. Deterministic fallback (`DEFAULT_USD_TO_PHP_FALLBACK = 58`)
 */
export async function getUsdToPhpRateInfo(): Promise<FxRateResult> {
  const envRate = parsePositiveRate(readServerEnv("USD_TO_PHP_RATE"));
  if (envRate) {
    return {
      rate: envRate,
      source: "env",
      fetchedAt: new Date().toISOString(),
    };
  }

  const now = Date.now();
  if (cachedRate && now - cachedRate.fetchedAtMs < CACHE_TTL_MS) {
    return {
      rate: cachedRate.rate,
      source: "cache",
      fetchedAt: cachedRate.fetchedAtIso,
    };
  }

  const isTestEnv =
    typeof process !== "undefined" &&
    (Boolean(process.env["VITEST"]) || process.env["NODE_ENV"] === "test");

  if (!isTestEnv) {
    const liveRate = await fetchLiveUsdToPhp();
    if (liveRate) {
      const fetchedAtIso = new Date(now).toISOString();
      cachedRate = { rate: liveRate, fetchedAtMs: now, fetchedAtIso };
      return {
        rate: liveRate,
        source: "live",
        fetchedAt: fetchedAtIso,
      };
    }
  }

  // Use stale cached value if live refresh failed, otherwise reference fallback
  if (cachedRate) {
    return {
      rate: cachedRate.rate,
      source: "cache",
      fetchedAt: cachedRate.fetchedAtIso,
    };
  }

  return {
    rate: DEFAULT_USD_TO_PHP_FALLBACK,
    source: "fallback",
    fetchedAt: new Date(now).toISOString(),
  };
}

export function resetFxCacheForTests() {
  cachedRate = null;
}
