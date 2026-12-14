import { describe, expect, it } from "vitest";

import {
  buildPurchaseOrderMailtoUrl,
  buildPurchaseOrderPrintHtml,
  buildSupplierTelHref,
  computeReceivingLineInspection,
  computeReceivingSummary,
  formatPurchaseOrderSummaryText,
  isPoOutreachUnlocked,
  isPoReceivable,
  normalizePoStatus,
  poFilterMatches,
  poStatusLabel,
  type PurchaseOrderPrintable,
} from "./po-workflow";
import type { UnitConversionRule } from "./units";

describe("purchase order lifecycle helpers", () => {
  it("normalizes lifecycle statuses and enforces approval gates", () => {
    expect(normalizePoStatus("pending_approval")).toBe("pending_approval");
    expect(normalizePoStatus("ordered")).toBe("sent");
    expect(normalizePoStatus("completed")).toBe("received");

    expect(poStatusLabel("pending_approval")).toBe("Pending approval");
    expect(poStatusLabel("sent")).toBe("Confirmed");

    expect(isPoOutreachUnlocked("pending_approval")).toBe(false);
    expect(isPoOutreachUnlocked("draft")).toBe(false);
    expect(isPoOutreachUnlocked("cancelled")).toBe(false);
    expect(isPoOutreachUnlocked("approved")).toBe(true);
    expect(isPoOutreachUnlocked("sent")).toBe(true);

    expect(isPoReceivable("pending_approval")).toBe(false);
    expect(isPoReceivable("approved")).toBe(true);
    expect(isPoReceivable("sent")).toBe(true);
    expect(isPoReceivable("partially_received")).toBe(true);
    expect(isPoReceivable("closed")).toBe(false);
    expect(isPoReceivable("received")).toBe(false);

    expect(poFilterMatches("closed", "received")).toBe(true);
    expect(poFilterMatches("draft", "pending_approval")).toBe(true);
  });

  it("computes exact actuals, variances, and unit conversions for receiving", () => {
    const rules: UnitConversionRule[] = [
      { product_id: "item-beans", from_unit: "box", to_unit: "kg", factor: 5 },
    ];

    // Ordered 2 boxes (10 kg) at 1500/box; delivered 8 kg, 1 kg damaged, at 320/kg actual cost
    const line = computeReceivingLineInspection(
      {
        poItemId: "poi-1",
        itemId: "item-beans",
        name: "Roast Beans",
        stockUnit: "kg",
        orderedQty: 2,
        previouslyProcessedQty: 0,
        remainingExpectedQty: 2,
        expectedUnit: "box",
        expectedUnitCost: 1500, // 300/kg expected
        actualDeliveredQty: 8,
        actualRejectedQty: 1,
        actualUnit: "kg",
        actualUnitCost: 320,
        qualityStatus: "partial_issue",
        qualityNotes: "1 kg torn sack",
      },
      rules,
    );

    expect(line.validationError).toBeNull();
    expect(line.conversionFactor).toBe(1);
    expect(line.remainingExpectedInActualUnit).toBe(10);
    expect(line.expectedCostInActualUnit).toBe(300);
    expect(line.acceptedGoodQty).toBe(7);
    expect(line.acceptedStockQty).toBe(7);
    expect(line.stockUnitCost).toBe(320);
    expect(line.qtyVariance).toBe(-3);
    expect(line.costVariancePerUnit).toBe(20);
    expect(line.expectedLineTotal).toBe(3000);
    expect(line.actualLineTotal).toBe(2240);
    expect(line.totalVariance).toBe(-760);
    expect(line.isShortLine).toBe(true);
    expect(line.hasVariance).toBe(true);

    const summary = computeReceivingSummary([line]);
    expect(summary.hasShortDelivery).toBe(true);
    expect(summary.hasErrors).toBe(false);
    expect(summary.actualTotal).toBe(2240);
    expect(summary.totalAcceptedStockUnits).toBe(7);
    expect(summary.totalRejectedUnits).toBe(1);
  });

  it("validates rejected quantities and metric conversions", () => {
    const validMetric = computeReceivingLineInspection({
      itemId: "item-sugar",
      name: "White Sugar",
      stockUnit: "kg",
      orderedQty: 5,
      previouslyProcessedQty: 0,
      remainingExpectedQty: 5,
      expectedUnit: "kg",
      expectedUnitCost: 80,
      actualDeliveredQty: 5000,
      actualRejectedQty: 0,
      actualUnit: "g",
      actualUnitCost: 0.08,
      qualityStatus: "passed",
      qualityNotes: "",
    });
    expect(validMetric.validationError).toBeNull();
    expect(validMetric.acceptedStockQty).toBe(5);
    expect(validMetric.stockUnitCost).toBe(80);
    expect(validMetric.actualLineTotal).toBe(400);
    expect(validMetric.isShortLine).toBe(false);

    const invalid = computeReceivingLineInspection({
      itemId: "item-sugar",
      name: "White Sugar",
      stockUnit: "kg",
      orderedQty: 5,
      previouslyProcessedQty: 0,
      remainingExpectedQty: 5,
      expectedUnit: "kg",
      expectedUnitCost: 80,
      actualDeliveredQty: 3,
      actualRejectedQty: 4,
      actualUnit: "kg",
      actualUnitCost: 80,
      qualityStatus: "rejected",
      qualityNotes: "",
    });
    expect(invalid.validationError).toContain("cannot exceed delivered quantity");
    expect(computeReceivingSummary([invalid]).hasErrors).toBe(true);
  });

  it("formats safe tel/mailto outreach links and XSS-escaped printable HTML", () => {
    expect(buildSupplierTelHref("+63 (917) 555-0199")).toBe("tel:+639175550199");
    expect(buildSupplierTelHref("123")).toBeNull();

    const printable: PurchaseOrderPrintable = {
      poNumber: "PO-0042",
      status: "approved",
      date: "Dec 14",
      expectedDate: "2026-12-20",
      approvedAt: "2026-12-14T08:00:00Z",
      supplierName: 'Acme <script>alert("xss")</script>',
      supplierEmail: "orders@acme.ph",
      supplierPhone: "+639175550199",
      total: 1500,
      items: [{ name: "Arabica Beans", ordered: 3, unit: "kg", unitCost: 500 }],
    };

    const text = formatPurchaseOrderSummaryText(printable, "Daraven Cafe", "PHP");
    expect(text).toContain("PURCHASE ORDER PO-0042");
    expect(text).toContain("Arabica Beans — 3 kg");

    const mailto = buildPurchaseOrderMailtoUrl(printable, "Daraven Cafe", "PHP");
    expect(mailto.startsWith("mailto:orders@acme.ph?subject=")).toBe(true);
    expect(mailto).toContain("PO-0042");

    const html = buildPurchaseOrderPrintHtml({
      po: printable,
      businessName: "Daraven Cafe",
      businessLogoUrl: "javascript:alert(1)",
      currencyCode: "PHP",
    });
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;alert");
    expect(html).not.toContain("javascript:alert");
  });
});
