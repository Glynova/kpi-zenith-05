import { readFileSync } from "node:fs";
import path from "node:path";

import type { StatutoryRulesetRecord } from "../types";

export const PH_SCHEMA_MIGRATION_REL_PATH =
  "supabase/migrations/20261220000100_multi_country_payroll_schema.sql";

/**
 * Extracts the seeded global `PH_STATUTORY` `data_json` payload directly from
 * `supabase/migrations/20261220000100_multi_country_payroll_schema.sql`.
 *
 * Fails loudly (never skips or falls back) if the migration file or seed JSON
 * block cannot be located or parsed.
 */
export function loadPhSeedJsonFromMigration(rootDir = process.cwd()): {
  countryCode: string;
  code: string;
  version: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  data: unknown;
} {
  const fullPath = path.join(rootDir, PH_SCHEMA_MIGRATION_REL_PATH);
  const sql = readFileSync(fullPath, "utf8");

  const insertMatch = sql.match(
    /INSERT INTO public\.statutory_rulesets\s*\([\s\S]*?\)\s*VALUES\s*\(([\s\S]*?)\)\s*ON CONFLICT/i,
  );
  if (!insertMatch || !insertMatch[1]) {
    throw new Error(
      `Could not find statutory_rulesets seed INSERT block in ${PH_SCHEMA_MIGRATION_REL_PATH}`,
    );
  }

  const valuesSql = insertMatch[1];
  const jsonMatch = valuesSql.match(/'(\{[\s\S]*?\})'::jsonb/);
  if (!jsonMatch || !jsonMatch[1]) {
    throw new Error(
      `Could not extract JSONB literal from statutory_rulesets seed in ${PH_SCHEMA_MIGRATION_REL_PATH}`,
    );
  }

  const metaMatch = valuesSql.match(
    /'([A-Z]{2})'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*DATE\s+'(\d{4}-\d{2}-\d{2})'\s*,\s*(NULL|DATE\s+'\d{4}-\d{2}-\d{2}')/i,
  );
  if (!metaMatch) {
    throw new Error(
      `Could not parse metadata columns from statutory_rulesets seed in ${PH_SCHEMA_MIGRATION_REL_PATH}`,
    );
  }

  const effectiveToRaw = metaMatch[5]!;
  const effectiveTo =
    effectiveToRaw.toUpperCase() === "NULL"
      ? null
      : (effectiveToRaw.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null);

  return {
    countryCode: metaMatch[1]!,
    code: metaMatch[2]!,
    version: metaMatch[3]!,
    effectiveFrom: metaMatch[4]!,
    effectiveTo,
    data: JSON.parse(jsonMatch[1].replace(/''/g, "'")),
  };
}

/**
 * Builds a complete `StatutoryRulesetRecord` from the real migration SQL seed
 * for use in unit, drift, and differential tests.
 */
export function loadPhSeedRulesetRecord(rootDir = process.cwd()): StatutoryRulesetRecord {
  const seed = loadPhSeedJsonFromMigration(rootDir);
  return {
    id: "seed-ph-statutory-2025-1",
    businessId: null,
    legalEntityId: null,
    countryCode: seed.countryCode,
    code: seed.code,
    version: seed.version,
    effectiveFrom: seed.effectiveFrom,
    effectiveTo: seed.effectiveTo,
    status: "active",
    data: seed.data,
  };
}
