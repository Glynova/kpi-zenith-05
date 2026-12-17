import { describe, expect, it } from "vitest";
import {
  WIZARD_STEPS,
  activeDependentsForDisable,
  computePresetDiff,
  disableFeatureWithDependents,
  enableFeatureWithPrerequisites,
  hydrateSetupDraft,
  planUnitMutations,
  planWarehouseMutations,
  validateConversionRule,
  validateConversionRules,
} from "./setup-wizard";

describe("setup-wizard helpers", () => {
  it("defines all 9 single-location wizard steps in the expected sequence", () => {
    expect(WIZARD_STEPS).toEqual([
      "Business profile",
      "Legal & tax",
      "What you sell",
      "Inventory & tracking",
      "Sales & purchasing",
      "Units",
      "Costing",
      "Product defaults",
      "Review",
    ]);
  });

  it("hydrates from DB records on completed business and ignores stale completed drafts", () => {
    const draft = hydrateSetupDraft({
      business: {
        name: "Beef N Buns",
        type: "restaurant",
        country: "PH",
        currency: "PHP",
        timezone: "Asia/Manila",
      },
      compliance: {
        jurisdiction: "PH",
        vat_registration_type: "vat",
        tin: "123-456-789",
        legal_name: "Beef N Buns Inc.",
      },
      settings: {
        track_quantity: true,
        track_cost: true,
        enable_bom: true,
        costing_method: "fifo",
        tax_name: "VAT",
        tax_rate: 12,
        tax_inclusive: true,
        allow_negative_stock: true,
      },
      warehouses: [{ id: "w1", name: "Commissary", type: "kitchen", location: "Makati" }],
      units: [{ code: "kg" }, { code: "g" }],
      conversions: [{ from_unit: "kg", to_unit: "g", factor: 1000 }],
      onboarding: { completed: true, draft: { name: "Stale Draft Name" } },
    });

    expect(draft.name).toBe("Beef N Buns");
    expect(draft.legal.vat_registration_type).toBe("vat");
    expect(draft.legal.tin).toBe("123-456-789");
    expect(draft.costing).toBe("fifo");
    expect(draft.salesAndPurchasing.allow_negative_stock).toBe(true);
    expect(draft.locations[0]?.name).toBe("Commissary");
    expect(draft.units).toEqual(["kg", "g"]);
  });

  it("resumes unfinished onboarding drafts over DB state", () => {
    const draft = hydrateSetupDraft({
      business: { name: "Old Name", type: "retail", country: "US" },
      onboarding: {
        completed: false,
        draft: { name: "New Draft Name", legal: { tin: "999-000" } },
      },
    });
    expect(draft.name).toBe("New Draft Name");
    expect(draft.legal.tin).toBe("999-000");
  });

  it("pulls in prerequisites on enable and surfaces transitive dependents on disable", () => {
    const enabled = enableFeatureWithPrerequisites({ track_quantity: false }, "enable_production");
    expect(enabled.enable_production).toBe(true);
    expect(enabled.enable_bom).toBe(true);
    expect(enabled.track_quantity).toBe(true);

    const deps = activeDependentsForDisable(enabled, "track_quantity");
    expect(deps).toContain("enable_production");

    const disabled = disableFeatureWithDependents(enabled, "track_quantity");
    expect(disabled.track_quantity).toBe(false);
    expect(disabled.enable_production).toBe(false);
  });

  it("computes explicit preset diff without overriding locked costing", () => {
    const diff = computePresetDiff(
      { track_quantity: true, enable_bom: false },
      "fifo",
      "restaurant",
      true,
    );
    expect(diff.featureChanges.some((c) => c.key === "enable_bom" && c.to === true)).toBe(true);
    expect(diff.costingChange).toBeNull();
  });

  it("rejects cross-family physical conversions while allowing same-family and packaging rules", () => {
    expect(validateConversionRule({ from_unit: "kg", to_unit: "g", factor: 1000 })).toBeNull();
    expect(validateConversionRule({ from_unit: "L", to_unit: "ml", factor: 1000 })).toBeNull();
    expect(validateConversionRule({ from_unit: "case", to_unit: "pcs", factor: 24 })).toBeNull();
    expect(validateConversionRule({ from_unit: "bag", to_unit: "kg", factor: 25 })).toBeNull();

    expect(validateConversionRule({ from_unit: "kg", to_unit: "ml", factor: 1000 })).toMatch(
      /Cannot convert weight/,
    );
    expect(validateConversionRule({ from_unit: "kg", to_unit: "pcs", factor: 10 })).toMatch(
      /Cannot convert weight/,
    );
    expect(validateConversionRule({ from_unit: "kg", to_unit: "kg", factor: 1 })).toMatch(/itself/);
    expect(
      validateConversionRules([
        { from_unit: "KG", to_unit: "grams", factor: 1000 },
        { from_unit: "kg", to_unit: "g", factor: 1000 },
      ]),
    ).toHaveLength(1);
  });

  it("keeps a single primary warehouse and deduplicates starter units case-insensitively", () => {
    const whPlan = planWarehouseMutations(
      [{ id: "w1", name: "Main Store", is_default: true }],
      [
        { name: "main store", type: "store", address: "" },
        { name: "Kitchen", type: "kitchen", address: "BGC" },
      ],
      true,
    );
    expect(whPlan.updates).toHaveLength(0);
    expect(whPlan.inserts).toHaveLength(0);

    const freshWhPlan = planWarehouseMutations(
      [],
      [
        { name: "Primary Shop", type: "store", address: "Makati" },
        { name: "Extra Branch", type: "warehouse", address: "QC" },
      ],
      true,
    );
    expect(freshWhPlan.updates).toHaveLength(0);
    expect(freshWhPlan.inserts).toHaveLength(1);
    expect(freshWhPlan.inserts[0]?.name).toBe("Primary Shop");

    const unitPlan = planUnitMutations(
      ["PCS", "kg"],
      [{ from_unit: "KG", to_unit: "G" }],
      ["pcs", "kg", "g"],
      [
        { from_unit: "kg", to_unit: "g", factor: 1000 },
        { from_unit: "l", to_unit: "ml", factor: 1000 },
      ],
    );
    expect(unitPlan.unitsToInsert.map((u) => u.code)).toEqual(["g"]);
    expect(unitPlan.conversionsToInsert).toEqual([{ from_unit: "l", to_unit: "ml", factor: 1000 }]);
  });
});
