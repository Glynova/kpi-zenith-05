import { beforeEach, describe, expect, it } from "vitest";
import {
  approveRateChange,
  buildGstDocumentSnapshot,
  calculateGlobalTax,
  computeErpTaxSummary,
  getTaxModule,
  isGstJurisdiction,
  listBusinessRegistrations,
  listDocumentSnapshots,
  listNonGstGuardrailModules,
  resetGlobalGstPreviewStore,
  saveBusinessRegistration,
  saveDocumentSnapshot,
  submitRateChangeForReview,
} from "./index";

describe("Registry guardrails, governance gate, snapshots & tenant isolation", () => {
  beforeEach(() => {
    resetGlobalGstPreviewStore();
  });

  it("never misclassifies UK, PH, AE, SA, or MY as GST", () => {
    const nonGst = ["GB", "PH", "AE", "SA", "MY"];
    expect(
      listNonGstGuardrailModules()
        .map((m) => m.definition.countryCode)
        .sort(),
    ).toEqual(nonGst.slice().sort());
    for (const code of nonGst) {
      expect(isGstJurisdiction(code), `${code} must not be classified as GST`).toBe(false);
      expect(getTaxModule(code)?.definition.supportsUsStyleLocalTax).toBe(false);
    }
    expect(getTaxModule("MY")?.definition.primaryRegime).toBe("sst");
    expect(getTaxModule("PH")?.definition.primaryRegime).toBe("vat");
    expect(getTaxModule("GB")?.definition.primaryRegime).toBe("vat");
  });

  it("enforces admin role check before activating rate changes (forward-only versioning)", () => {
    const draft = submitRateChangeForReview({
      businessId: "biz-1",
      rateVersionId: "au-gst-std-v1",
      countryCode: "AU",
      jurisdictionCode: "AU",
      proposedRatePercent: "12.5",
      proposedComponents: [{ componentCode: "GST", ratePercent: "12.5", creditable: true }],
      effectiveFrom: "2027-01-01",
      reason: "Simulated statutory amendment",
      sourceUrl: "https://www.ato.gov.au",
      requestedBy: "staff@example.com",
    });

    expect(() =>
      approveRateChange({
        businessId: "biz-1",
        requestId: draft.id,
        reviewer: "cashier@example.com",
        reviewerRole: "cashier",
      }),
    ).toThrow(/Admin approval required/);

    const approved = approveRateChange({
      businessId: "biz-1",
      requestId: draft.id,
      reviewer: "owner@example.com",
      reviewerRole: "admin",
    });
    expect(approved.request.status).toBe("approved");
    expect(approved.newVersion.version).toBe(2);

    // Historical date still uses v1 (10%), future date uses v2 (12.5%)
    const hist = calculateGlobalTax({
      businessId: "biz-1",
      countryCode: "AU",
      documentDate: "2026-06-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "AU",
      destinationJurisdictionCode: "AU",
      counterpartyKind: "b2b",
      approvedRateVersions: [approved.newVersion],
      lines: [
        {
          lineId: "1",
          description: "Old",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "100.00",
        },
      ],
    });
    expect(hist.taxTotal).toBe("10.00");

    const future = calculateGlobalTax({
      businessId: "biz-1",
      countryCode: "AU",
      documentDate: "2027-02-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "AU",
      destinationJurisdictionCode: "AU",
      counterpartyKind: "b2b",
      approvedRateVersions: [approved.newVersion],
      lines: [
        {
          lineId: "1",
          description: "New",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "100.00",
        },
      ],
    });
    expect(future.taxTotal).toBe("12.50");
  });

  it("enforces tenant isolation for registrations and immutability for snapshots", () => {
    saveBusinessRegistration({
      businessId: "tenant-A",
      countryCode: "AU",
      jurisdictionCode: "AU",
      authorityAcronym: "ATO",
      registrationType: "primary",
      identifierKey: "abn",
      identifierValue: "51 824 753 556",
      effectiveFrom: "2026-01-01",
      isActive: true,
    });
    expect(listBusinessRegistrations("tenant-A")).toHaveLength(1);
    expect(listBusinessRegistrations("tenant-B")).toHaveLength(0);

    const calc = calculateGlobalTax({
      businessId: "tenant-A",
      countryCode: "AU",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "AU",
      destinationJurisdictionCode: "AU",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "1",
          description: "Item",
          supplyType: "goods",
          quantity: "1",
          unitAmount: "100.00",
        },
      ],
    });
    const snap = buildGstDocumentSnapshot({
      id: "snap-immutable-1",
      documentNumber: "INV-001",
      documentType: "invoice",
      result: calc,
    });
    saveDocumentSnapshot(snap);
    expect(listDocumentSnapshots("tenant-A")).toHaveLength(1);
    expect(listDocumentSnapshots("tenant-B")).toHaveLength(0);
    expect(() => saveDocumentSnapshot(snap)).toThrow(/immutable/);
  });

  it("provides balanced ERP cross-module summaries and excludes collected tax from revenue", () => {
    const summary = computeErpTaxSummary({
      businessId: "biz-erp",
      countryCode: "IN",
      documentDate: "2026-04-01",
      direction: "sales",
      pricingMode: "exclusive",
      originJurisdictionCode: "IN-MH",
      destinationJurisdictionCode: "IN-MH",
      counterpartyKind: "b2b",
      lines: [
        {
          lineId: "1",
          description: "Item",
          supplyType: "goods",
          quantity: "2",
          unitAmount: "500.00",
        },
      ],
    });
    expect(summary.isJournalBalanced).toBe(true);
    const revenueLine = summary.journalLines.find((j) => j.accountCode === "4000-REV");
    expect(revenueLine?.credit).toBe("1000.00"); // Tax excluded from revenue
  });
});
