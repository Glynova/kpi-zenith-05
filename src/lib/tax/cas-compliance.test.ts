import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canManageTaxSettings } from "@/lib/permissions";
import { buildBirReturnSummary, buildBookReport } from "./books";
import { generateCasDocumentationPack } from "./cas-docs";
import { canTransmitLiveEis, mapSaleToBirEisJson } from "./eis";
import { createDefaultBusinessTaxProfile, getCountryPack } from "./packs";
import {
  validateBusinessTaxCodeSave,
  validateTaxOverrideSave,
  validateTaxProfileSave,
} from "./validation";

describe("BIR CAS Readiness, Guardrails, Books & EIS Checklist", () => {
  it("Guardrails block VAT without TIN, locked preset rate edits, missing override reasons, and retroactive dates", () => {
    const invalidVat = createDefaultBusinessTaxProfile("b1", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "",
      legalEntityName: "Juan Shop",
      registeredAddress: "Manila",
    });
    expect(validateTaxProfileSave(invalidVat).valid).toBe(false);

    const closedPeriodViolation = createDefaultBusinessTaxProfile("b1", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "123-456-789",
      legalEntityName: "Juan Shop",
      registeredAddress: "Manila",
      statusEffectiveFrom: "2026-03-15",
    });
    expect(validateTaxProfileSave(closedPeriodViolation, null, "2026-03-31").valid).toBe(false);

    const lockedCodeEdit = validateBusinessTaxCodeSave(
      { code: "VAT12", name: "VAT", customRate: 15 },
      {
        id: "c1",
        businessId: "b1",
        presetRuleId: "rule-1",
        code: "VAT12",
        name: "VAT",
        rate: 12,
        taxCategory: "output_tax",
        scope: "both",
        validFrom: "2024-01-01",
        isActive: true,
        isDefaultSales: true,
        isDefaultPurchase: false,
        isLocked: true,
        isArchived: false,
      },
    );
    expect(lockedCodeEdit.valid).toBe(false);

    const missingReasonOverride = validateTaxOverrideSave({
      targetType: "item",
      targetId: "p1",
      taxCodeId: "c1",
      reason: "",
      validFrom: "2026-01-01",
    });
    expect(missingReasonOverride.valid).toBe(false);
  });

  it("Enforces CAS separation of duties RBAC (only owner, admin, accountant may change tax settings)", () => {
    expect(canManageTaxSettings("owner")).toBe(true);
    expect(canManageTaxSettings("admin")).toBe(true);
    expect(canManageTaxSettings("accountant")).toBe(true);
    expect(canManageTaxSettings("cashier")).toBe(false);
    expect(canManageTaxSettings("warehouse_staff")).toBe(false);
    expect(canManageTaxSettings("auditor")).toBe(false);
    expect(canManageTaxSettings(null)).toBe(false);
  });

  it("Generates all 8 CAS Books of Accounts and BIR 2550Q / Form 2307 schedules cleanly", () => {
    const profile = createDefaultBusinessTaxProfile("b1", {
      countryCode: "PH",
      taxStatus: "vat_registered",
      tin: "123-456-789",
      legalEntityName: "Daraven Retail Inc.",
      registeredAddress: "BGC, Taguig",
    });

    const sales = [
      {
        id: "s1",
        receiptNo: "SI-0001",
        date: "2026-06-01",
        customerId: "c1",
        customerName: "Acme PH",
        customerTin: "987654321",
        method: "Cash",
        status: "Paid",
        vatableAmount: 1000,
        vatAmount: 120,
        vatExemptAmount: 0,
        zeroRatedAmount: 0,
        statutoryDiscountAmount: 0,
        total: 1120,
      },
    ];
    const purchases = [
      {
        id: "p1",
        reference: "PO-0001",
        date: "2026-06-02",
        supplierId: "sup1",
        supplierName: "SupplyCo",
        supplierTin: "111222333",
        status: "Received",
        vatableAmount: 500,
        inputVatAmount: 60,
        exemptAmount: 0,
        zeroRatedAmount: 0,
        withholdingAmount: 10,
        withholdingAtcCode: "WC160",
        total: 560,
      },
    ];
    const expenses = [
      {
        id: "e1",
        date: "2026-06-03",
        reference: "EXP-1",
        title: "Utilities",
        category: "Power",
        paidWith: "Cash",
        amount: 250,
        withholdingAmount: 0,
      },
    ];
    const journals = [
      {
        entryNumber: "JE-1",
        entryDate: "2026-06-01",
        journalType: "sales",
        reference: "SI-0001",
        memo: "Sale",
        accountCode: "1100",
        accountName: "Cash",
        debit: 1120,
        credit: 0,
      },
      {
        entryNumber: "JE-1",
        entryDate: "2026-06-01",
        journalType: "sales",
        reference: "SI-0001",
        memo: "Sale",
        accountCode: "4000",
        accountName: "Sales",
        debit: 0,
        credit: 1000,
      },
      {
        entryNumber: "JE-1",
        entryDate: "2026-06-01",
        journalType: "sales",
        reference: "SI-0001",
        memo: "VAT",
        accountCode: "2200",
        accountName: "Output VAT",
        debit: 0,
        credit: 120,
      },
    ];

    for (const key of [
      "sales_journal",
      "purchase_journal",
      "cash_receipts",
      "cash_disbursements",
      "general_journal",
      "general_ledger",
      "ar_subsidiary",
      "ap_subsidiary",
    ] as const) {
      const report = buildBookReport(key, { sales, purchases, expenses, journals });
      expect(report.rows.length).toBeGreaterThan(0);
    }

    const gj = buildBookReport("general_journal", { sales, purchases, expenses, journals });
    expect(gj.totals.Debit).toBe(gj.totals.Credit);

    const returns = buildBirReturnSummary("June 2026", profile, sales, purchases, []);
    expect(returns.vat2550Q.netVatPayable).toBe(60); // 120 output - 60 input
    expect(returns.ewtRemittance.totalTaxWithheld).toBe(10);
    expect(returns.ewtRemittance.form2307Certificates[0].atcCode).toBe("WC160");
  });

  it("Enforces BIR EIS PTI gating (CAS alone cannot transmit) and builds BIR EIS JSON", () => {
    const profileNoPti = createDefaultBusinessTaxProfile("b1", {
      countryCode: "PH",
      tin: "123-456-789",
      legalEntityName: "Daraven Retail",
      registeredAddress: "Manila",
      eisConfig: {
        enabled: true,
        hasPtiPermit: false,
        ptiNumber: "",
        casPermitNumber: "CAS-2026-001",
        eisCertificationStatus: "not_applied",
        rmc982026Deadline: "2026-12-31",
      },
    });
    expect(canTransmitLiveEis(profileNoPti).ready).toBe(false);

    const profileWithPti = {
      ...profileNoPti,
      eisConfig: { ...profileNoPti.eisConfig, hasPtiPermit: true, ptiNumber: "PTI-2026-99" },
    };
    expect(canTransmitLiveEis(profileWithPti).ready).toBe(true);

    const payload = mapSaleToBirEisJson(profileWithPti, {
      documentType: "pos_sale",
      documentId: "s1",
      documentNumber: "SI-0001",
      issuedAtIso: "2026-06-15T10:00:00Z",
      currencyCode: "PHP",
      buyerName: "Acme",
      buyerTin: "999-888-777",
      vatableSales: 100,
      vatAmount: 12,
      vatExemptSales: 0,
      zeroRatedSales: 0,
      statutoryDiscount: 0,
      withholdingTax: 0,
      total: 112,
      items: [
        {
          description: "Item A",
          quantity: 1,
          unitPrice: 112,
          taxCode: "VAT12",
          taxRate: 12,
          taxAmount: 12,
          lineTotal: 112,
        },
      ],
    });
    expect(payload.schemaVersion).toBe("BIR-EIS-JSON-v1");
    expect(payload.seller.ptiPermitNo).toBe("PTI-2026-99");
    expect(payload.taxSummary.vatAmount).toBe(12);
  });

  it("Generates complete CAS documentation & SQL migration enforces no-delete / RLS / Asia/Manila controls", () => {
    const profile = createDefaultBusinessTaxProfile("b1", {
      legalEntityName: "Daraven Retail",
      tin: "123-456-789",
    });
    const docs = generateCasDocumentationPack(profile, getCountryPack("PH"));
    expect(docs.userManualMarkdown).toContain("Settings > Tax");
    expect(docs.dataDictionaryMarkdown).toContain("document_tax_snapshots");
    expect(docs.booksAndReportsMarkdown).toContain("Sales Journal");
    expect(docs.systemControlsAndReleaseLogMarkdown).toContain("RMC 98-2026");

    const sql = fs.readFileSync(
      path.resolve("supabase/migrations/20261208000100_multi_country_tax_and_bir_cas.sql"),
      "utf8",
    );
    expect(sql).toContain("guard_snapshot_immutability");
    expect(sql).toContain("guard_settings_audit_append_only");
    expect(sql).toContain("guard_journal_immutability");
    expect(sql).toContain("can_manage_tax_settings");
    expect(sql).toContain("Asia/Manila");
    expect(sql).toContain("rmc_110_2026_hosted_eis");
  });
});
