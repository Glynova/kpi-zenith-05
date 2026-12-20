import type {
  RulesetResolutionResult,
  StatutoryRulesetQuery,
  StatutoryRulesetRecord,
  StatutoryRulesetRepository,
} from "./types";

function normalizeCountry(raw?: string | null): string {
  return String(raw ?? "")
    .trim()
    .toUpperCase();
}

function normalizeCode(raw?: string | null): string {
  return String(raw ?? "").trim();
}

function normalizeIsoDate(raw: string): string {
  const value = String(raw ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new RangeError(`Expected YYYY-MM-DD periodEnd date, received "${raw}"`);
  }
  return value;
}

/**
 * Matches active rulesets using the exact inclusive semantics of the database
 * exclusion constraint `daterange(effective_from, effective_to, '[]')`:
 *   effectiveFrom <= periodEnd && (effectiveTo === null || periodEnd <= effectiveTo)
 *
 * Precedence (highest to lowest):
 *   1. Legal-entity scope (`businessId` + `legalEntityId` both match)
 *   2. Tenant scope (`businessId` matches, `legalEntityId` is null)
 *   3. Global scope (`businessId` is null, `legalEntityId` is null)
 *
 * Returns a typed `NoRulesetResult` on zero matches (never throws).
 */
export function resolveRulesetFromRecords(
  records: readonly StatutoryRulesetRecord[],
  query: StatutoryRulesetQuery,
): RulesetResolutionResult {
  const countryCode = normalizeCountry(query.countryCode);
  const code = normalizeCode(query.code);
  const periodEnd = normalizeIsoDate(query.periodEnd);
  const businessId = query.businessId ?? null;
  const legalEntityId = query.legalEntityId ?? null;

  const eligible = records.filter((rec) => {
    if (!rec.isActive) return false;
    if (normalizeCountry(rec.countryCode) !== countryCode) return false;
    if (normalizeCode(rec.code) !== code) return false;
    if (rec.effectiveFrom > periodEnd) return false;
    if (rec.effectiveTo !== null && periodEnd > rec.effectiveTo) return false;
    return true;
  });

  const pickLatest = (
    matches: readonly StatutoryRulesetRecord[],
  ): StatutoryRulesetRecord | null => {
    if (matches.length === 0) return null;
    return [...matches].sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ?? null;
  };

  if (businessId && legalEntityId) {
    const entityMatch = pickLatest(
      eligible.filter((r) => r.businessId === businessId && r.legalEntityId === legalEntityId),
    );
    if (entityMatch) return { ok: true, ruleset: entityMatch };
  }

  if (businessId) {
    const tenantMatch = pickLatest(
      eligible.filter((r) => r.businessId === businessId && r.legalEntityId === null),
    );
    if (tenantMatch) return { ok: true, ruleset: tenantMatch };
  }

  const globalMatch = pickLatest(
    eligible.filter((r) => r.businessId === null && r.legalEntityId === null),
  );
  if (globalMatch) return { ok: true, ruleset: globalMatch };

  return {
    ok: false,
    reason: "NO_RULESET_MATCH",
    query: {
      countryCode,
      code,
      periodEnd,
      businessId,
      legalEntityId,
    },
  };
}

export class InMemoryStatutoryRulesetRepository implements StatutoryRulesetRepository {
  private readonly records: StatutoryRulesetRecord[];

  constructor(records: readonly StatutoryRulesetRecord[]) {
    this.records = [...records];
  }

  async resolveRuleset(query: StatutoryRulesetQuery): Promise<RulesetResolutionResult> {
    return resolveRulesetFromRecords(this.records, query);
  }
}

export interface SupabaseRulesetRow {
  id: string;
  business_id: string | null;
  legal_entity_id: string | null;
  country_code: string;
  code: string;
  version: string;
  effective_from: string;
  effective_to: string | null;
  is_active: boolean;
  data_json: unknown;
}

export interface SupabaseRulesetQueryClient {
  from(table: "statutory_rulesets"): {
    select(columns: string): {
      eq(
        column: string,
        value: string | boolean,
      ): {
        eq(
          column: string,
          value: string | boolean,
        ): {
          eq(
            column: string,
            value: string | boolean,
          ): {
            lte(
              column: string,
              value: string,
            ): {
              or(filters: string): PromiseLike<{
                data: SupabaseRulesetRow[] | null;
                error: { message: string } | null;
              }>;
            };
          };
        };
      };
    };
  };
}

function mapSupabaseRow(row: SupabaseRulesetRow): StatutoryRulesetRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    legalEntityId: row.legal_entity_id,
    countryCode: row.country_code,
    code: row.code,
    version: row.version,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    isActive: row.is_active,
    data: row.data_json,
  };
}

/**
 * Production repository adapter reading `public.statutory_rulesets` from Supabase.
 * Precedence and inclusive `period_end` matching are enforced via `resolveRulesetFromRecords`.
 */
export class SupabaseStatutoryRulesetRepository implements StatutoryRulesetRepository {
  private readonly client: SupabaseRulesetQueryClient;

  constructor(client: SupabaseRulesetQueryClient) {
    this.client = client;
  }

  async resolveRuleset(query: StatutoryRulesetQuery): Promise<RulesetResolutionResult> {
    const countryCode = normalizeCountry(query.countryCode);
    const code = normalizeCode(query.code);
    const periodEnd = normalizeIsoDate(query.periodEnd);

    const { data, error } = await this.client
      .from("statutory_rulesets")
      .select(
        "id, business_id, legal_entity_id, country_code, code, version, effective_from, effective_to, is_active, data_json",
      )
      .eq("country_code", countryCode)
      .eq("code", code)
      .eq("is_active", true)
      .lte("effective_from", periodEnd)
      .or(`effective_to.is.null,effective_to.gte.${periodEnd}`);

    if (error) {
      throw new Error(`Failed to query statutory_rulesets: ${error.message}`);
    }

    const records = (data ?? []).map(mapSupabaseRow);
    return resolveRulesetFromRecords(records, {
      ...query,
      countryCode,
      code,
      periodEnd,
    });
  }
}
