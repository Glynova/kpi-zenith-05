import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { PHPack, PhStatutoryRulesetSchema } from "./ph-pack";
import {
  PH_SCHEMA_MIGRATION_REL_PATH,
  loadPhSeedJsonFromMigration,
  loadPhSeedRulesetRecord,
} from "./ph-seed-loader";

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    return Object.fromEntries(entries.map(([k, v]) => [k, canonicalize(v)]));
  }
  return value;
}

describe("PH statutory ruleset migration drift test", () => {
  it("fails loudly if the schema migration file is missing", () => {
    const fullPath = path.join(process.cwd(), PH_SCHEMA_MIGRATION_REL_PATH);
    expect(
      existsSync(fullPath),
      `Missing migration file required for seed drift verification: ${PH_SCHEMA_MIGRATION_REL_PATH}`,
    ).toBe(true);
    expect(() => loadPhSeedJsonFromMigration("/nonexistent-dir-for-drift-check")).toThrow();
  });

  it("validates real migration seed JSON against PhStatutoryRulesetSchema and PHPack metadata", () => {
    const seed = loadPhSeedJsonFromMigration();
    const record = loadPhSeedRulesetRecord();
    const pack = new PHPack();

    expect(seed.countryCode).toBe(pack.countryCode);
    expect(seed.code).toBe(pack.rulesetCode);
    expect(seed.version).toBe(pack.version);
    expect(seed.effectiveFrom).toBe("2025-01-01");
    expect(seed.effectiveTo).toBeNull();

    // Must pass Zod validation without throwing
    const parsed = PhStatutoryRulesetSchema.parse(seed.data);
    expect(parsed.currency).toBe(pack.currencyCode);
    expect(parsed.currencyMinorUnit).toBe(2);
    expect(parsed.selectionRule).toBe("period_end");
    expect(parsed.birWithholdingSemiMonthly.brackets).toHaveLength(5);

    // Re-read raw SQL JSON directly to guarantee loadPhSeedRulesetRecord matches byte-for-byte
    const rawSql = readFileSync(path.join(process.cwd(), PH_SCHEMA_MIGRATION_REL_PATH), "utf8");
    const insertBlock = rawSql.match(
      /INSERT INTO public\.statutory_rulesets[\s\S]*?VALUES\s*\(([\s\S]*?)\)\s*ON CONFLICT/i,
    );
    const jsonMatch = insertBlock?.[1]?.match(/'(\{[\s\S]*?\})'::jsonb/);
    expect(jsonMatch?.[1]).toBeTruthy();
    const directParsed = JSON.parse(jsonMatch![1]!.replace(/''/g, "'"));
    expect(canonicalize(record.data)).toEqual(canonicalize(directParsed));
  });
});
