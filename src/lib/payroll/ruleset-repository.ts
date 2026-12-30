import type {
  RulesetResolutionResult,
  RulesetStatus,
  StatutoryRulesetListQuery,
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

export const STATUTORY_RULESET_SELECT_COLUMNS =
  "id, business_id, legal_entity_id, country_code, code, version, effective_from, effective_to, status, activated_at, activated_by, retired_at, retired_by, data_json";

/**
 * Matches active rulesets (`status === "active"`) using the exact inclusive semantics
 * of the database exclusion constraint `daterange(effective_from, effective_to, '[]')`:
 *   effectiveFrom <= periodEnd && (effectiveTo === null || periodEnd <= effectiveTo)
 *
 * Drafts and retired rows NEVER compute payroll.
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
    if (rec.status !== "active") return false;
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

  async listRulesets(query: StatutoryRulesetListQuery): Promise<StatutoryRulesetRecord[]> {
    const countryFilter = query.countryCode ? normalizeCountry(query.countryCode) : null;
    const codeFilter = query.code ? normalizeCode(query.code) : null;
    const includeDrafts = Boolean(query.includeDrafts);

    return this.records
      .filter((r) => {
        if (r.businessId !== query.businessId || r.legalEntityId !== query.legalEntityId) {
          return false;
        }
        if (countryFilter && normalizeCountry(r.countryCode) !== countryFilter) return false;
        if (codeFilter && normalizeCode(r.code) !== codeFilter) return false;
        if (!includeDrafts && r.status === "draft") return false;
        return true;
      })
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
  }

  async getDraft(params: {
    businessId: string;
    legalEntityId: string;
    rulesetId: string;
  }): Promise<StatutoryRulesetRecord | null> {
    return (
      this.records.find(
        (r) =>
          r.id === params.rulesetId &&
          r.businessId === params.businessId &&
          r.legalEntityId === params.legalEntityId &&
          r.status === "draft",
      ) ?? null
    );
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
  status: RulesetStatus;
  activated_at?: string | null;
  activated_by?: string | null;
  retired_at?: string | null;
  retired_by?: string | null;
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

export function mapSupabaseRulesetRow(row: SupabaseRulesetRow): StatutoryRulesetRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    legalEntityId: row.legal_entity_id,
    countryCode: row.country_code,
    code: row.code,
    version: row.version,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    status: row.status,
    activatedAt: row.activated_at ?? null,
    activatedBy: row.activated_by ?? null,
    retiredAt: row.retired_at ?? null,
    retiredBy: row.retired_by ?? null,
    data: row.data_json,
  };
}

/**
 * Production repository adapter reading `public.statutory_rulesets` from Supabase.
 * Reads `status = 'active'` exclusively for computation; drafts never compute payroll.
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
      .select(STATUTORY_RULESET_SELECT_COLUMNS)
      .eq("country_code", countryCode)
      .eq("code", code)
      .eq("status", "active")
      .lte("effective_from", periodEnd)
      .or(`effective_to.is.null,effective_to.gte.${periodEnd}`);

    if (error) {
      throw new Error(`Failed to query statutory_rulesets: ${error.message}`);
    }

    const records = (data ?? []).map(mapSupabaseRulesetRow);
    return resolveRulesetFromRecords(records, {
      ...query,
      countryCode,
      code,
      periodEnd,
    });
  }
}
