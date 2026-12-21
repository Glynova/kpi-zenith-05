import { describe, expect, it } from "vitest";

import {
  buildGmailDraftOpenUrl,
  buildGmailWebComposeUrl,
  buildPurchaseOrderEmailHtml,
  buildPurchaseOrderEmailPayload,
  buildPurchaseOrderMailtoUrl,
  buildPurchaseOrderPrintHtml,
  buildRfc2822MimeMessage,
  buildSupplierTelHref,
  computeReceivingLineInspection,
  computeReceivingSummary,
  encodeBase64UrlUtf8,
  formatPurchaseOrderSummaryText,
  isPoOutreachUnlocked,
  isPoReceivable,
  isValidSupplierEmail,
  normalizePoStatus,
  poFilterMatches,
  poStatusLabel,
  resolvePoOutreachDraftAction,
  sanitizeEmailHeaderValue,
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

  it("builds safe Gmail compose URLs, draft URLs, and sanitized RFC 2822 MIME payloads", () => {
    expect(isValidSupplierEmail("vendor@example.com")).toBe(true);
    expect(isValidSupplierEmail("bad\r\n@example.com")).toBe(false);
    expect(isValidSupplierEmail("missing-domain")).toBe(false);

    expect(sanitizeEmailHeaderValue("PO-1\r\nBcc: evil@attacker.test")).toBe(
      "PO-1 Bcc: evil@attacker.test",
    );

    const po: PurchaseOrderPrintable = {
      poNumber: "PO-0108",
      status: "approved",
      date: "2026-12-14",
      supplierName: "Manila Coffee Roasters",
      supplierEmail: "sales@manilacoffee.ph",
      total: 4250,
      items: [
        { name: "House Blend", ordered: 5, unit: "kg", unitCost: 650 },
        { name: "Oat Milk", ordered: 10, unit: "L", unitCost: 100 },
      ],
    };

    const payload = buildPurchaseOrderEmailPayload(po, "Daraven Café", "PHP");
    expect(payload.to).toBe("sales@manilacoffee.ph");
    expect(payload.subject).toContain("PO-0108");
    expect(payload.bodyText).toContain("House Blend — 5 kg");
    expect(payload.bodyText).toContain("Oat Milk — 10 L");

    const webUrl = buildGmailWebComposeUrl(po, "Daraven Café", "PHP");
    const parsedUrl = new URL(webUrl);
    expect(parsedUrl.origin).toBe("https://mail.google.com");
    expect(parsedUrl.searchParams.get("view")).toBe("cm");
    expect(parsedUrl.searchParams.get("to")).toBe("sales@manilacoffee.ph");
    expect(parsedUrl.searchParams.get("su")).toContain("PO-0108");
    expect(parsedUrl.searchParams.get("body")).toContain("House Blend");

    expect(buildGmailDraftOpenUrl("r123456789")).toBe(
      "https://mail.google.com/mail/u/0/#drafts?compose=r123456789",
    );
    expect(buildGmailDraftOpenUrl("bad id!@#")).toBe("https://mail.google.com/mail/u/0/#drafts");

    const mime = buildRfc2822MimeMessage({
      to: "sales@manilacoffee.ph",
      from: "buyer@daraven.ph",
      subject: "Purchase Order PO-0108 — Daraven Café",
      bodyText: payload.bodyText,
    });
    expect(mime).toContain("To: sales@manilacoffee.ph\r\n");
    expect(mime).toContain("From: buyer@daraven.ph\r\n");
    expect(mime).toContain("Subject: =?UTF-8?B?");
    expect(mime).toContain('Content-Type: text/plain; charset="UTF-8"');

    const encoded = encodeBase64UrlUtf8(mime);
    expect(encoded).not.toMatch(/[+/=]/);
  });

  it("builds Gmail-safe inline-styled PO email HTML without style blocks", () => {
    const html = buildPurchaseOrderEmailHtml({
      po: {
        poNumber: "PO-0205",
        status: "approved",
        date: "2026-12-21",
        supplierName: "Acme <Foods> & Co",
        supplierEmail: "orders@acmefoods.ph",
        notes: "Deliver before 10 AM\nCall guard on arrival",
        total: 1500,
        items: [{ name: "Sugar <White>", ordered: 3, unit: "kg", unitCost: 500 }],
      },
      businessName: "Kape Central",
      businessAddress: "123 Mabini St",
      currencyCode: "PHP",
    });

    expect(html).not.toContain("<style");
    expect(html).toContain("background:#0F172A");
    expect(html).toContain("Estimated Total");
    expect(html).toContain("Acme &lt;Foods&gt; &amp; Co");
    expect(html).toContain("Sugar &lt;White&gt;");
    expect(html).toContain("Deliver before 10 AM<br />Call guard on arrival");
    expect(html).toContain("123 Mabini St");
  });

  it("prompts for supplier email before preview or direct Gmail draft when missing or invalid", () => {
    expect(resolvePoOutreachDraftAction({ supplierEmail: "", action: "preview" })).toEqual({
      kind: "prompt_email",
      action: "preview",
    });
    expect(resolvePoOutreachDraftAction({ supplierEmail: null, action: "direct" })).toEqual({
      kind: "prompt_email",
      action: "direct",
    });
    expect(
      resolvePoOutreachDraftAction({ supplierEmail: "not-an-email", action: "preview" }),
    ).toEqual({
      kind: "prompt_email",
      action: "preview",
    });
    expect(
      resolvePoOutreachDraftAction({ supplierEmail: " orders@supplier.com ", action: "preview" }),
    ).toEqual({
      kind: "proceed",
      action: "preview",
    });
    expect(
      resolvePoOutreachDraftAction({ supplierEmail: "orders@supplier.com", action: "direct" }),
    ).toEqual({
      kind: "proceed",
      action: "direct",
    });
  });
});
