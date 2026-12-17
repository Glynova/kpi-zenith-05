import { supabase } from "@/integrations/supabase/client";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  DEFAULT_FINANCE_CARDS,
  normalizeFinanceSettings,
  readLocalFinanceSettings,
  writeLocalFinanceSettings,
  type FinanceTrackerSettings,
} from "@/lib/money-projection";

export const financeTrackerQueryKey = (businessId: string | null | undefined) =>
  ["finance-tracker", businessId ?? "none"] as const;

export async function loadFinanceTrackerSettings(
  businessId: string,
): Promise<FinanceTrackerSettings> {
  const local = readLocalFinanceSettings(businessId);
  const fallback: FinanceTrackerSettings = local ?? {
    cards: DEFAULT_FINANCE_CARDS,
    recurring: [],
  };

  if (!hasConfiguredSupabaseEnv()) {
    return fallback;
  }

  try {
    const { data } = await supabase
      .from("business_settings")
      .select("extra")
      .eq("business_id", businessId)
      .maybeSingle();

    const extraObj =
      data && "extra" in data && data.extra && typeof data.extra === "object"
        ? (data.extra as Record<string, unknown>)
        : null;
    const remote = extraObj?.finance_tracker;
    if (remote) {
      const normalized = normalizeFinanceSettings(remote);
      writeLocalFinanceSettings(businessId, normalized);
      return normalized;
    }
  } catch {
    // Keep local/default settings if remote read fails
  }

  return fallback;
}

export async function saveFinanceTrackerSettings(
  businessId: string,
  next: FinanceTrackerSettings,
): Promise<FinanceTrackerSettings> {
  const normalized = normalizeFinanceSettings(next);
  writeLocalFinanceSettings(businessId, normalized);

  if (!hasConfiguredSupabaseEnv()) {
    return normalized;
  }

  try {
    const { data } = await supabase
      .from("business_settings")
      .select("extra")
      .eq("business_id", businessId)
      .maybeSingle();

    const existingExtra =
      data && "extra" in data && data.extra && typeof data.extra === "object"
        ? (data.extra as Record<string, unknown>)
        : {};
    const mergedExtra = {
      ...existingExtra,
      finance_tracker: normalized,
    };

    await supabase
      .from("business_settings")
      .update({ extra: mergedExtra } as never)
      .eq("business_id", businessId);
  } catch {
    // Local copy is already saved
  }

  return normalized;
}
