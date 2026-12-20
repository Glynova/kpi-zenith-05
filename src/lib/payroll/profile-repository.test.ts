import { describe, expect, it } from "vitest";

import { computeEmployeePayrollStatutory } from "./orchestrator";
import { PHPack } from "./packs/ph-pack";
import { loadPhSeedRulesetRecord } from "./packs/ph-seed-loader";
import {
  bulkSavePayrollProfiles,
  loadBusinessPayrollContexts,
  mergeDualReadPayrollContexts,
  savePayrollProfile,
  type PayrollProfileDbClient,
} from "./profile-repository";
import { PackRegistry } from "./registry";
import { InMemoryStatutoryRulesetRepository } from "./ruleset-repository";

function createInMemoryDualWriteClient(seed: {
  businessId: string;
  legalEntities: Array<Record<string, unknown>>;
  employments: Array<Record<string, unknown>>;
  profiles?: Array<Record<string, unknown>>;
  businessSettingsExtra?: Record<string, unknown>;
}) {
  const legalEntities = [...seed.legalEntities];
  const employments = [...seed.employments];
  const profiles = [...(seed.profiles ?? [])];
  let businessSettingsExtra: Record<string, unknown> = {
    ...(seed.businessSettingsExtra ?? {}),
  };
  const ops: Array<{ table: string; op: string; payload?: unknown }> = [];

  const client: PayrollProfileDbClient = {
    from(table: string) {
      if (table === "legal_entities") {
        return {
          select() {
            return {
              eq: async () => ({ data: legalEntities, error: null }),
            };
          },
        };
      }
      if (table === "employments") {
        return {
          select() {
            const filters: Record<string, unknown> = {};
            const q = {
              eq(col: string, val: unknown) {
                filters[col] = val;
                return q;
              },
              order() {
                return q;
              },
              limit() {
                return q;
              },
              then(resolve: (v: unknown) => unknown) {
                const matched = employments.filter((r) =>
                  Object.entries(filters).every(([k, v]) => r[k] === v),
                );
                return Promise.resolve({ data: matched, error: null }).then(resolve);
              },
              maybeSingle: async () => {
                const matched = employments.filter((r) =>
                  Object.entries(filters).every(([k, v]) => r[k] === v),
                );
                return { data: matched[0] ?? null, error: null };
              },
            };
            return q;
          },
        };
      }
      if (table === "payroll_profiles") {
        return {
          select() {
            return {
              eq: async () => ({ data: profiles, error: null }),
            };
          },
          upsert(payload: Record<string, unknown>) {
            ops.push({ table, op: "upsert", payload });
            const idx = profiles.findIndex((p) => p.employment_id === payload.employment_id);
            const savedRow = {
              id: idx >= 0 ? String(profiles[idx]!.id) : `prof-${String(payload.employment_id)}`,
              legacy_source: idx >= 0 ? (profiles[idx]!.legacy_source ?? null) : null,
              ...payload,
            };
            if (idx >= 0) {
              profiles[idx] = savedRow;
            } else {
              profiles.push(savedRow);
            }
            return {
              select() {
                return {
                  single: async () => ({ data: savedRow, error: null }),
                };
              },
            };
          },
        };
      }
      if (table === "business_settings") {
        return {
          select() {
            ops.push({ table, op: "select" });
            return {
              eq() {
                return {
                  maybeSingle: async () => ({
                    data: { extra: businessSettingsExtra },
                    error: null,
                  }),
                };
              },
            };
          },
          update(payload: { extra: Record<string, unknown> }) {
            ops.push({ table, op: "update", payload });
            return {
              eq: async () => {
                businessSettingsExtra = payload.extra;
                return { error: null };
              },
            };
          },
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };

  return {
    client,
    ops,
    getProfiles: () => profiles,
    getBusinessSettingsExtra: () => businessSettingsExtra,
  };
}

describe("mode-aware dual-read & dual-write payroll profile repository", () => {
  const BIZ_ID = "11111111-1111-4111-8111-111111111111";
  const LE_ID = "22222222-2222-4222-8222-222222222222";
  const EMP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const EMP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const EMP_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const EMPL_A = "33333333-3333-4333-8333-333333333333";
  const EMPL_B = "44444444-4444-4444-8444-444444444444";

  const baseFixture = {
    businessId: BIZ_ID,
    employeeIds: [EMP_A, EMP_B, EMP_C],
    legalEntityRows: [
      {
        id: LE_ID,
        business_id: BIZ_ID,
        code: "MAIN",
        legal_name: "Daraven PH",
        country_code: "PH",
        currency_code: "PHP",
        locale: "en-PH",
      },
    ],
    employmentRows: [
      {
        id: EMPL_A,
        business_id: BIZ_ID,
        employee_id: EMP_A,
        legal_entity_id: LE_ID,
        work_country: "PH",
        tax_residency: "PH",
        pay_frequency: "semi_monthly",
        is_primary: true,
      },
      {
        id: EMPL_B,
        business_id: BIZ_ID,
        employee_id: EMP_B,
        legal_entity_id: LE_ID,
        work_country: null,
        tax_residency: null,
        pay_frequency: "semi_monthly",
        is_primary: true,
      },
    ],
    profileRows: [
      {
        id: "prof-a",
        business_id: BIZ_ID,
        employment_id: EMPL_A,
        statutory_mode: "MANUAL",
        country_pack_version: "2025.1",
        tax_status: "S-1",
        component_flags: {
          includeSss: true,
          includePhilHealth: false,
          includePagIbig: true,
          includeWithholdingTax: true,
        },
        manual_overrides: { manualSss: 350 },
        labels: { allowanceLabel: "Meal", otherDeductionLabel: "Loan" },
        legacy_source: null,
      },
    ],
    legacyJsonConfigs: {
      [EMP_A]: { mode: "auto" as const, taxStatus: "Regular" },
      [EMP_B]: { mode: "auto" as const, taxStatus: "MWE" },
    },
  };

  it("reads payroll_profiles first in PACK/SHADOW mode, falls back to legacy JSON, and defaults to OFF", () => {
    const merged = mergeDualReadPayrollContexts({
      ...baseFixture,
      engineMode: "PACK",
    });

    expect(merged[EMP_A]?.source).toBe("payroll_profiles");
    expect(merged[EMP_A]?.config.mode).toBe("manual");
    expect(merged[EMP_A]?.config.taxStatus).toBe("S-1");
    expect(merged[EMP_A]?.config.manualSss).toBe(350);
    expect(merged[EMP_A]?.config.includePhilHealth).toBe(false);
    expect(merged[EMP_A]?.legalEntity?.locale).toBe("en-PH");

    expect(merged[EMP_B]?.source).toBe("legacy_json");
    expect(merged[EMP_B]?.legacySource).toBe("staff_statutory_configs");
    expect(merged[EMP_B]?.config.mode).toBe("auto");
    expect(merged[EMP_B]?.config.taxStatus).toBe("MWE");

    expect(merged[EMP_C]?.source).toBe("default");
    expect(merged[EMP_C]?.config.mode).toBe("off");
  });

  it("reads legacy JSON first in LEGACY mode and falls back to payroll_profiles if JSON entry is missing", () => {
    const merged = mergeDualReadPayrollContexts({
      ...baseFixture,
      legacyJsonConfigs: {
        [EMP_A]: { mode: "auto", taxStatus: "Regular" },
      },
      profileRows: [
        ...baseFixture.profileRows,
        {
          id: "prof-b",
          business_id: BIZ_ID,
          employment_id: EMPL_B,
          statutory_mode: "AUTO",
          country_pack_version: "2025.1",
          tax_status: "MWE",
          component_flags: {},
          manual_overrides: {},
          labels: {},
          legacy_source: null,
        },
      ],
      engineMode: "LEGACY",
    });

    expect(merged[EMP_A]?.source).toBe("legacy_json");
    expect(merged[EMP_A]?.config.mode).toBe("auto");
    expect(merged[EMP_A]?.config.taxStatus).toBe("Regular");

    // EMP_B has no legacy JSON entry, so LEGACY mode falls back to payroll_profiles
    expect(merged[EMP_B]?.source).toBe("payroll_profiles");
    expect(merged[EMP_B]?.config.taxStatus).toBe("MWE");
  });

  it("dual-writes single and bulk saves to both payroll_profiles and business_settings.extra while preserving unrelated keys", async () => {
    const mem = createInMemoryDualWriteClient({
      businessId: BIZ_ID,
      legalEntities: baseFixture.legalEntityRows,
      employments: baseFixture.employmentRows,
      businessSettingsExtra: {
        unrelated_setting: "keep-me",
        staff_statutory_configs: {
          "existing-emp": { mode: "auto", taxStatus: "Regular" },
        },
      },
    });

    await savePayrollProfile({
      client: mem.client,
      businessId: BIZ_ID,
      employeeId: EMP_A,
      config: { mode: "auto", taxStatus: "Regular" },
    });

    const contextsAfterSingle = await loadBusinessPayrollContexts({
      client: mem.client,
      businessId: BIZ_ID,
      employeeIds: [EMP_A, EMP_B],
      legacyJsonConfigs: mem.getBusinessSettingsExtra().staff_statutory_configs as Record<
        string,
        Record<string, unknown>
      >,
      engineMode: "PACK",
    });

    await bulkSavePayrollProfiles({
      client: mem.client,
      businessId: BIZ_ID,
      employeeIds: [EMP_A, EMP_B],
      patch: { mode: "off" },
      existingContexts: contextsAfterSingle,
    });

    const profileUpserts = mem.ops.filter(
      (o) => o.table === "payroll_profiles" && o.op === "upsert",
    );
    const settingsUpdates = mem.ops.filter(
      (o) => o.table === "business_settings" && o.op === "update",
    );
    expect(profileUpserts).toHaveLength(3);
    // 1 for single save + 1 batched update for bulk save
    expect(settingsUpdates).toHaveLength(2);

    const extra = mem.getBusinessSettingsExtra();
    expect(extra.unrelated_setting).toBe("keep-me");
    const mirrored = extra.staff_statutory_configs as Record<string, { mode: string }>;
    expect(mirrored["existing-emp"]?.mode).toBe("auto");
    expect(mirrored[EMP_A]?.mode).toBe("off");
    expect(mirrored[EMP_B]?.mode).toBe("off");
  });

  it("rollback safety: editing in PACK then rolling back to LEGACY yields identical calculation output", async () => {
    const seedRuleset = loadPhSeedRulesetRecord();
    const registry = new PackRegistry([new PHPack()]);
    const repo = new InMemoryStatutoryRulesetRepository([seedRuleset]);

    const mem = createInMemoryDualWriteClient({
      businessId: BIZ_ID,
      legalEntities: baseFixture.legalEntityRows,
      employments: baseFixture.employmentRows,
      profiles: baseFixture.profileRows,
      businessSettingsExtra: {
        payroll_engine_mode: "PACK",
        // Stale legacy config before the PACK edit
        staff_statutory_configs: {
          [EMP_A]: { mode: "auto", taxStatus: "Regular" },
        },
      },
    });

    // Edit EMP_A in PACK mode to MANUAL with explicit overrides (dual-writes both stores).
    await savePayrollProfile({
      client: mem.client,
      businessId: BIZ_ID,
      employeeId: EMP_A,
      config: {
        mode: "manual",
        taxStatus: "S-1",
        manualSss: 425,
        manualPhilHealth: 210,
        manualPagIbig: 100,
        manualWithholdingTax: 333.5,
      },
    });

    // Compute in PACK mode reading payroll_profiles first.
    const packContexts = await loadBusinessPayrollContexts({
      client: mem.client,
      businessId: BIZ_ID,
      employeeIds: [EMP_A],
      legacyJsonConfigs: mem.getBusinessSettingsExtra().staff_statutory_configs as Record<
        string,
        Record<string, unknown>
      >,
      engineMode: "PACK",
    });
    expect(packContexts[EMP_A]?.source).toBe("payroll_profiles");

    const beforeRollback = await computeEmployeePayrollStatutory({
      request: {
        businessId: BIZ_ID,
        employeeId: EMP_A,
        periodEnd: "2026-06-15",
        periodGrossPay: 22000,
        periodFactor: 0.5,
        config: packContexts[EMP_A]!.config,
        workCountry: "PH",
        tenantEngineMode: "PACK",
      },
      registry,
      rulesetRepository: repo,
    });

    // Roll back tenant to LEGACY mode reading legacy JSON first.
    const legacyContexts = await loadBusinessPayrollContexts({
      client: mem.client,
      businessId: BIZ_ID,
      employeeIds: [EMP_A],
      legacyJsonConfigs: mem.getBusinessSettingsExtra().staff_statutory_configs as Record<
        string,
        Record<string, unknown>
      >,
      engineMode: "LEGACY",
    });
    expect(legacyContexts[EMP_A]?.source).toBe("legacy_json");

    const afterRollback = await computeEmployeePayrollStatutory({
      request: {
        businessId: BIZ_ID,
        employeeId: EMP_A,
        periodEnd: "2026-06-15",
        periodGrossPay: 22000,
        periodFactor: 0.5,
        config: legacyContexts[EMP_A]!.config,
        workCountry: "PH",
        tenantEngineMode: "LEGACY",
      },
      registry,
      rulesetRepository: repo,
    });

    expect(beforeRollback.servedBy).toBe("PACK");
    expect(afterRollback.servedBy).toBe("LEGACY");
    expect(afterRollback.statutory).toEqual(beforeRollback.statutory);
    expect(afterRollback.totalEmployeeStatutoryMinor).toBe(
      beforeRollback.totalEmployeeStatutoryMinor,
    );
    expect(afterRollback.totalEmployerStatutoryMinor).toBe(
      beforeRollback.totalEmployerStatutoryMinor,
    );
  });
});
