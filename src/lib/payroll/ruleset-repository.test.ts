import { describe, expect, it, vi } from "vitest";

import { PHPack } from "./packs/ph-pack";
import { loadPhSeedRulesetRecord } from "./packs/ph-seed-loader";
import {
  InMemoryStatutoryRulesetRepository,
  SupabaseStatutoryRulesetRepository,
  type SupabaseRulesetQueryClient,
  type SupabaseRulesetRow,
} from "./ruleset-repository";
import type { StatutoryRulesetRecord } from "./types";

const BASE_SEED = loadPhSeedRulesetRecord();

function makeRecord(overrides: Partial<StatutoryRulesetRecord>): StatutoryRulesetRecord {
  return {
    ...BASE_SEED,
    id: "rec-default",
    ...overrides,
  };
}

describe("StatutoryRulesetRepository", () => {
  it("resolves precedence legal_entity -> business -> global", async () => {
    const repo = new InMemoryStatutoryRulesetRepository([
      makeRecord({ id: "global", businessId: null, legalEntityId: null, version: "2025.1" }),
      makeRecord({ id: "tenant", businessId: "biz-1", legalEntityId: null, version: "2025.2" }),
      makeRecord({
        id: "entity",
        businessId: "biz-1",
        legalEntityId: "ent-1",
        version: "2025.3",
      }),
    ]);

    const entityHit = await repo.resolveRuleset({
      countryCode: "PH",
      code: "PH_STATUTORY",
      periodEnd: "2026-06-15",
      businessId: "biz-1",
      legalEntityId: "ent-1",
    });
    expect(entityHit.ok && entityHit.ruleset.id).toBe("entity");

    const tenantHit = await repo.resolveRuleset({
      countryCode: "PH",
      code: "PH_STATUTORY",
      periodEnd: "2026-06-15",
      businessId: "biz-1",
      legalEntityId: "ent-other",
    });
    expect(tenantHit.ok && tenantHit.ruleset.id).toBe("tenant");

    const globalHit = await repo.resolveRuleset({
      countryCode: "PH",
      code: "PH_STATUTORY",
      periodEnd: "2026-06-15",
      businessId: "biz-other",
    });
    expect(globalHit.ok && globalHit.ruleset.id).toBe("global");
  });

  it("applies inclusive effective_from and effective_to bounds using period_end and ignores drafts/retired", async () => {
    const repo = new InMemoryStatutoryRulesetRepository([
      makeRecord({
        id: "bounded",
        effectiveFrom: "2026-01-01",
        effectiveTo: "2026-06-30",
        status: "active",
      }),
      makeRecord({
        id: "retired",
        effectiveFrom: "2026-07-01",
        effectiveTo: null,
        status: "retired",
      }),
      makeRecord({
        id: "draft-overlapping",
        effectiveFrom: "2026-07-01",
        effectiveTo: null,
        status: "draft",
      }),
    ]);

    const dayBefore = await repo.resolveRuleset({
      countryCode: "PH",
      code: "PH_STATUTORY",
      periodEnd: "2025-12-31",
    });
    expect(dayBefore).toMatchObject({ ok: false, reason: "NO_RULESET_MATCH" });

    const exactStart = await repo.resolveRuleset({
      countryCode: "PH",
      code: "PH_STATUTORY",
      periodEnd: "2026-01-01",
    });
    expect(exactStart.ok && exactStart.ruleset.id).toBe("bounded");

    const exactEnd = await repo.resolveRuleset({
      countryCode: "PH",
      code: "PH_STATUTORY",
      periodEnd: "2026-06-30",
    });
    expect(exactEnd.ok && exactEnd.ruleset.id).toBe("bounded");

    const dayAfter = await repo.resolveRuleset({
      countryCode: "PH",
      code: "PH_STATUTORY",
      periodEnd: "2026-07-01",
    });
    // Both retired and draft rows must be skipped; zero matches return typed NoRulesetResult without throwing
    expect(dayAfter).toMatchObject({ ok: false, reason: "NO_RULESET_MATCH" });
  });

  it("scopes listRulesets and getDraft by business, legal entity, and includeDrafts flag", async () => {
    const repo = new InMemoryStatutoryRulesetRepository([
      makeRecord({
        id: "ent-active",
        businessId: "biz-1",
        legalEntityId: "ent-1",
        code: "GENERIC",
        countryCode: "DE",
        effectiveFrom: "2025-01-01",
        status: "active",
      }),
      makeRecord({
        id: "ent-draft",
        businessId: "biz-1",
        legalEntityId: "ent-1",
        code: "GENERIC",
        countryCode: "DE",
        effectiveFrom: "2026-01-01",
        status: "draft",
      }),
      makeRecord({
        id: "ent-retired",
        businessId: "biz-1",
        legalEntityId: "ent-1",
        code: "GENERIC",
        countryCode: "DE",
        effectiveFrom: "2024-01-01",
        status: "retired",
      }),
      makeRecord({
        id: "other-ent-draft",
        businessId: "biz-1",
        legalEntityId: "ent-2",
        code: "GENERIC",
        countryCode: "DE",
        effectiveFrom: "2026-01-01",
        status: "draft",
      }),
    ]);

    const adminList = await repo.listRulesets({
      businessId: "biz-1",
      legalEntityId: "ent-1",
      code: "GENERIC",
      includeDrafts: true,
    });
    expect(adminList.map((r) => r.id)).toEqual(["ent-draft", "ent-active", "ent-retired"]);

    const memberList = await repo.listRulesets({
      businessId: "biz-1",
      legalEntityId: "ent-1",
      code: "GENERIC",
      includeDrafts: false,
    });
    expect(memberList.map((r) => r.id)).toEqual(["ent-active", "ent-retired"]);

    const draft = await repo.getDraft({
      businessId: "biz-1",
      legalEntityId: "ent-1",
      rulesetId: "ent-draft",
    });
    expect(draft?.id).toBe("ent-draft");

    const wrongEntityDraft = await repo.getDraft({
      businessId: "biz-1",
      legalEntityId: "ent-2",
      rulesetId: "ent-draft",
    });
    expect(wrongEntityDraft).toBeNull();
  });

  it("fails loudly via Zod when ruleset data_json is malformed", () => {
    const pack = new PHPack();
    expect(() => pack.parseRuleset({ currency: "PHP", sss: { employeeRate: 99 } })).toThrow();
  });

  it("queries Supabase with expected status='active' and inclusive period_end filters and propagates errors", async () => {
    const sampleRow: SupabaseRulesetRow = {
      id: "sb-1",
      business_id: null,
      legal_entity_id: null,
      country_code: "PH",
      code: "PH_STATUTORY",
      version: "2025.1",
      effective_from: "2025-01-01",
      effective_to: null,
      status: "active",
      data_json: BASE_SEED.data,
    };

    const orMock = vi.fn().mockResolvedValue({ data: [sampleRow], error: null });
    const lteMock = vi.fn().mockReturnValue({ or: orMock });
    const eqStatusMock = vi.fn().mockReturnValue({ lte: lteMock });
    const eqCodeMock = vi.fn().mockReturnValue({ eq: eqStatusMock });
    const eqCountryMock = vi.fn().mockReturnValue({ eq: eqCodeMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqCountryMock });
    const fromMock = vi.fn().mockReturnValue({ select: selectMock });

    const client: SupabaseRulesetQueryClient = { from: fromMock };
    const repo = new SupabaseStatutoryRulesetRepository(client);

    const res = await repo.resolveRuleset({
      countryCode: "ph",
      code: "PH_STATUTORY",
      periodEnd: "2026-06-15",
    });
    expect(res.ok && res.ruleset.id).toBe("sb-1");
    expect(fromMock).toHaveBeenCalledWith("statutory_rulesets");
    expect(eqCountryMock).toHaveBeenCalledWith("country_code", "PH");
    expect(eqCodeMock).toHaveBeenCalledWith("code", "PH_STATUTORY");
    expect(eqStatusMock).toHaveBeenCalledWith("status", "active");
    expect(lteMock).toHaveBeenCalledWith("effective_from", "2026-06-15");
    expect(orMock).toHaveBeenCalledWith("effective_to.is.null,effective_to.gte.2026-06-15");

    orMock.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    await expect(
      repo.resolveRuleset({
        countryCode: "PH",
        code: "PH_STATUTORY",
        periodEnd: "2026-06-15",
      }),
    ).rejects.toThrow(/boom/);
  });
});
