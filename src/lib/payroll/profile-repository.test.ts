import { describe, expect, it } from "vitest";

import { computeEmployeePayrollStatutory } from "./orchestrator";
import { PHPack } from "./packs/ph-pack";
import { loadPhSeedRulesetRecord } from "./packs/ph-seed-loader";
import {
  bulkSavePayrollProfiles,
  loadBusinessPayrollContexts,
  mergeDualReadPayrollContexts,
  PayrollDualWriteError,
  reconcilePayrollDualWrite,
  savePayrollProfile,
  type DualWriteFailureEvent,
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
  failProfileUpsertOn?: (payload: Record<string, unknown>, callNumber: number) => string | null;
  failLegacyUpdate?: () => string | null;
}) {
  const legalEntities = [...seed.legalEntities];
  const employments = [...seed.employments];
  const profiles = [...(seed.profiles ?? [])];
  let businessSettingsExtra: Record<string, unknown> = {
    ...(seed.businessSettingsExtra ?? {}),
  };
  const ops: Array<{ table: string; op: string; payload?: unknown }> = [];
  let profileUpsertCount = 0;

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
            profileUpsertCount += 1;
            const errMsg = seed.failProfileUpsertOn?.(payload, profileUpsertCount) ?? null;
            if (errMsg) {
              return {
                select() {
                  return {
                    single: async () => ({ data: null, error: { message: errMsg } }),
                  };
                },
              };
            }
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
                const errMsg = seed.failLegacyUpdate?.() ?? null;
                if (errMsg) {
                  return { error: { message: errMsg } };
                }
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

  it("surfaces PayrollDualWriteError and logs PII-free event when payroll_profiles succeeds and legacy JSON fails, then reconciles", async () => {
    let failLegacy = true;
    const events: DualWriteFailureEvent[] = [];
    const mem = createInMemoryDualWriteClient({
      businessId: BIZ_ID,
      legalEntities: baseFixture.legalEntityRows,
      employments: baseFixture.employmentRows,
      businessSettingsExtra: {
        staff_statutory_configs: {
          [EMP_A]: { mode: "auto", taxStatus: "Regular" },
        },
      },
      failLegacyUpdate: () => (failLegacy ? "settings write timeout" : null),
    });

    await expect(
      savePayrollProfile({
        client: mem.client,
        businessId: BIZ_ID,
        employeeId: EMP_A,
        config: { mode: "manual", taxStatus: "S-1", manualSss: 500 },
        dualWriteLogger: { logFailure: (e) => events.push(e) },
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof PayrollDualWriteError &&
        err.operation === "save" &&
        err.succeededStore === "payroll_profiles" &&
        err.failedStore === "legacy_json" &&
        err.reconcileRequired === true
      );
    });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      businessId: BIZ_ID,
      employeeIds: [EMP_A],
      operation: "save",
      succeededStore: "payroll_profiles",
      failedStore: "legacy_json",
      reconcileRequired: true,
    });
    // Must not contain config payload/values or PII keys.
    const serialized = JSON.stringify(events[0]);
    expect(serialized).not.toContain("manualSss");
    expect(serialized).not.toContain("500");
    expect(serialized).not.toContain("email");
    expect(serialized).not.toContain("name");

    // Reconcile from authoritative payroll_profiles once DB recovers.
    failLegacy = false;
    const rec = await reconcilePayrollDualWrite({
      client: mem.client,
      businessId: BIZ_ID,
      sourceStore: "payroll_profiles",
    });
    expect(rec).toMatchObject({
      sourceStore: "payroll_profiles",
      targetStore: "legacy_json",
      driftedCount: 1,
      repairedCount: 1,
      repairedEmployeeIds: [EMP_A],
    });

    const legacyAfter = mem.getBusinessSettingsExtra().staff_statutory_configs as Record<
      string,
      { mode: string; taxStatus: string; manualSss: number | null }
    >;
    expect(legacyAfter[EMP_A]?.mode).toBe("manual");
    expect(legacyAfter[EMP_A]?.manualSss).toBe(500);
  });

  it("surfaces PayrollDualWriteError and logs PII-free event when legacy JSON succeeds and payroll_profiles fails, then reconciles", async () => {
    let failProfile = true;
    const events: DualWriteFailureEvent[] = [];
    const mem = createInMemoryDualWriteClient({
      businessId: BIZ_ID,
      legalEntities: baseFixture.legalEntityRows,
      employments: baseFixture.employmentRows,
      profiles: baseFixture.profileRows,
      failProfileUpsertOn: () => (failProfile ? "profiles table locked" : null),
    });

    await expect(
      savePayrollProfile({
        client: mem.client,
        businessId: BIZ_ID,
        employeeId: EMP_A,
        config: { mode: "manual", taxStatus: "MWE", manualSss: 123 },
        writeOrder: "legacy_first",
        dualWriteLogger: { logFailure: (e) => events.push(e) },
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof PayrollDualWriteError &&
        err.operation === "save" &&
        err.succeededStore === "legacy_json" &&
        err.failedStore === "payroll_profiles" &&
        err.reconcileRequired === true
      );
    });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      businessId: BIZ_ID,
      employeeIds: [EMP_A],
      succeededStore: "legacy_json",
      failedStore: "payroll_profiles",
      reconcileRequired: true,
    });

    // Reconcile back from legacy_json -> payroll_profiles once DB recovers.
    failProfile = false;
    const rec = await reconcilePayrollDualWrite({
      client: mem.client,
      businessId: BIZ_ID,
      sourceStore: "legacy_json",
    });
    expect(rec).toMatchObject({
      sourceStore: "legacy_json",
      targetStore: "payroll_profiles",
      driftedCount: 1,
      repairedCount: 1,
      skippedWithoutEmploymentCount: 0,
      repairedEmployeeIds: [EMP_A],
    });

    const contexts = await loadBusinessPayrollContexts({
      client: mem.client,
      businessId: BIZ_ID,
      employeeIds: [EMP_A],
      engineMode: "PACK",
    });
    expect(contexts[EMP_A]?.config.taxStatus).toBe("MWE");
    expect(contexts[EMP_A]?.config.manualSss).toBe(123);
  });

  it("bulkSavePayrollProfiles reports partial failure and logs PII-free event without swallowing errors", async () => {
    const events: DualWriteFailureEvent[] = [];
    const mem = createInMemoryDualWriteClient({
      businessId: BIZ_ID,
      legalEntities: baseFixture.legalEntityRows,
      employments: baseFixture.employmentRows,
      failProfileUpsertOn: (_payload, callNumber) =>
        callNumber === 2 ? "constraint violation on row 2" : null,
    });

    await expect(
      bulkSavePayrollProfiles({
        client: mem.client,
        businessId: BIZ_ID,
        employeeIds: [EMP_A, EMP_B],
        patch: { mode: "off" },
        dualWriteLogger: { logFailure: (e) => events.push(e) },
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof PayrollDualWriteError &&
        err.operation === "bulk_save" &&
        err.succeededStore === "payroll_profiles" &&
        err.failedStore === "payroll_profiles" &&
        err.reconcileRequired === true
      );
    });

    expect(events).toHaveLength(1);
    expect(events[0]?.reason).toContain("constraint violation on row 2");
  });

  it("inherits default legal entity for unlinked employees and fills blank country from business setup without overwriting confirmed countries", () => {
    const mergedBlank = mergeDualReadPayrollContexts({
      businessId: BIZ_ID,
      employeeIds: [EMP_C],
      legalEntityRows: [
        {
          id: LE_ID,
          business_id: BIZ_ID,
          code: "DEFAULT",
          legal_name: "Setup Business",
          country_code: null,
          currency_code: "PHP",
          locale: null,
          is_default: true,
        },
      ],
      employmentRows: [],
      profileRows: [],
      fallbackBusinessCountry: "PH",
    });
    expect(mergedBlank[EMP_C]?.legalEntity?.id).toBe(LE_ID);
    expect(mergedBlank[EMP_C]?.legalEntity?.countryCode).toBe("PH");
    expect(mergedBlank[EMP_C]?.legalEntity?.locale).toBe("en-PH");

    // Confirmed country on the default entity is never overwritten
    const mergedConfirmed = mergeDualReadPayrollContexts({
      businessId: BIZ_ID,
      employeeIds: [EMP_C],
      legalEntityRows: [
        {
          id: LE_ID,
          business_id: BIZ_ID,
          code: "DEFAULT",
          legal_name: "SG Subsidiary",
          country_code: "SG",
          currency_code: "SGD",
          locale: "en-SG",
          is_default: true,
        },
      ],
      employmentRows: [],
      profileRows: [],
      fallbackBusinessCountry: "PH",
    });
    expect(mergedConfirmed[EMP_C]?.legalEntity?.countryCode).toBe("SG");
    expect(mergedConfirmed[EMP_C]?.legalEntity?.locale).toBe("en-SG");
  });
});
