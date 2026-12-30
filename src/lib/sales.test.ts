import { describe, expect, it } from "vitest";

import {
  ManagerApprovalRequiredError,
  orderTotals,
  toSalesError,
  validateStatutoryDiscount,
  type CartLine,
  type StatutoryDiscountRule,
} from "./sales";
import { extractErrorDetails, extractErrorMessage } from "./setup-helpers";

function line(
  quantity: number,
  unit_price: number,
  tax_rate: number,
  discount = 0,
  discount_type: CartLine["discount_type"] = "amount",
): CartLine {
  return {
    key: `${quantity}-${unit_price}`,
    product_id: "product",
    product_name: "Test item",
    quantity,
    unit_price,
    unit_cost: 0,
    discount,
    discount_type,
    tax_rate,
    tax_type: "VAT",
  };
}

describe("sale totals", () => {
  it("calculates one item with 12% exclusive tax", () => {
    expect(orderTotals([line(1, 35, 12)])).toMatchObject({
      subtotal: 35,
      discount: 0,
      tax: 4.2,
      total: 39.2,
    });
  });

  it("sums rounded lines with different quantities", () => {
    expect(orderTotals([line(2, 70, 12), line(3, 35, 12)])).toMatchObject({
      subtotal: 245,
      discount: 0,
      tax: 29.4,
      total: 274.4,
    });
  });

  it("applies item and percentage order discounts before scaling tax", () => {
    expect(
      orderTotals([line(2, 50, 12, 10)], {
        orderDiscount: 10,
        orderDiscountType: "percent",
      }),
    ).toMatchObject({ subtotal: 90, discount: 19, tax: 9.72, total: 90.72 });

    expect(orderTotals([line(1, 35, 12, 10, "percent")])).toMatchObject({
      subtotal: 31.5,
      discount: 3.5,
      tax: 3.78,
      total: 35.28,
    });
  });

  it("rounds decimal line prices before summing", () => {
    expect(orderTotals([line(3, 9.99, 12)])).toMatchObject({
      subtotal: 29.97,
      discount: 0,
      tax: 3.6,
      total: 33.57,
    });
  });

  it("keeps VAT-exempt and zero-rated lines out of VAT while retaining their sale value", () => {
    expect(
      orderTotals([
        { ...line(1, 100, 12), tax_type: "VAT_EXEMPT" },
        { ...line(1, 50, 12), tax_type: "ZERO_RATED" },
      ]),
    ).toMatchObject({ subtotal: 150, tax: 0, total: 150 });
  });

  it("does not add embedded tax a second time for inclusive prices", () => {
    expect(orderTotals([line(1, 112, 12)], { taxInclusive: true })).toMatchObject({
      subtotal: 100,
      discount: 0,
      tax: 12,
      total: 112,
    });

    expect(orderTotals([line(1, 112, 12, 10)], { taxInclusive: true })).toMatchObject({
      subtotal: 91.07,
      discount: 10,
      tax: 10.93,
      total: 102,
    });

    expect(
      orderTotals([line(1, 112, 12)], {
        taxInclusive: true,
        orderDiscount: 10,
        orderDiscountType: "amount",
      }),
    ).toMatchObject({ subtotal: 100, discount: 10, tax: 10.8, total: 100.8 });
  });

  it("validates configured statutory discount evidence and eligible tax treatment", () => {
    const rule: StatutoryDiscountRule = {
      rate: 20,
      vat_treatment: "eligible_items_exempt",
    };
    const base = {
      type: "senior_citizen",
      buyerName: "Buyer Name",
      buyerId: "ID-123",
      buyerTin: "123-456-789",
      rule,
      orderDiscount: 20,
      orderDiscountType: "percent" as const,
      eligibleConfirmed: true,
      lines: [{ ...line(1, 100, 12), tax_type: "VAT_EXEMPT" as const }],
    };
    expect(validateStatutoryDiscount(base)).toBeNull();
    expect(validateStatutoryDiscount({ ...base, buyerId: "" })).toContain("ID number");
    expect(validateStatutoryDiscount({ ...base, buyerTin: "" })).toContain("TIN");
    expect(
      validateStatutoryDiscount({
        ...base,
        rule: { ...rule, require_tin: false },
        buyerTin: "",
      }),
    ).toBeNull();
    expect(
      validateStatutoryDiscount({
        ...base,
        lines: [line(1, 100, 12)],
      }),
    ).toContain("VAT-exempt");
    expect(
      validateStatutoryDiscount({
        ...base,
        rule: { ...rule, vat_treatment: "manual_review" },
      }),
    ).toContain("Configure and verify");
  });
});

describe("POS error extraction and preservation", () => {
  it("extracts PostgREST code, message, details, and hint from plain objects", () => {
    const pgErr = {
      code: "42883",
      message: "function public.require_capability(uuid, text, text) does not exist",
      details: "No function matches the given name and argument types.",
      hint: "You might need to add explicit type casts.",
    };
    expect(extractErrorDetails(pgErr, "Could not complete sale.")).toEqual({
      message:
        "function public.require_capability(uuid, text, text) does not exist (No function matches the given name and argument types.)",
      code: "42883",
      details: "No function matches the given name and argument types.",
      hint: "You might need to add explicit type casts.",
    });
    expect(extractErrorMessage(pgErr, "Could not complete sale.")).toContain(
      "42883".length ? "require_capability" : "",
    );
  });

  it("unwraps nested error and cause chains as well as HTTP status errors", () => {
    const nested = {
      error: {
        code: "P0001",
        message: "Only an authorized manager may override a product tax type",
        hint: "Use manager role",
      },
    };
    expect(extractErrorDetails(nested, "Fallback")).toEqual({
      message: "Only an authorized manager may override a product tax type",
      code: "P0001",
      hint: "Use manager role",
    });

    const causeErr = new Error("", {
      cause: { code: "42703", message: "column bi.component_id does not exist" },
    });
    expect(extractErrorDetails(causeErr, "Fallback")).toEqual({
      message: "column bi.component_id does not exist",
      code: "42703",
    });

    expect(
      extractErrorDetails({ status: 500, statusText: "Internal Server Error" }, "Fallback"),
    ).toEqual({
      message: "HTTP 500 Internal Server Error",
    });
  });

  it("preserves PostgREST metadata on thrown sales errors and detects manager PIN requirements", () => {
    const err = toSalesError(
      {
        code: "42501",
        message: "Cannot run cash register",
        details: "Permission denied for cash_registers",
        hint: "Open a register first",
      },
      "Could not complete sale.",
    ) as Error & { code?: string; details?: string; hint?: string };

    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe("Cannot run cash register (Permission denied for cash_registers)");
    expect(err.code).toBe("42501");
    expect(err.details).toBe("Permission denied for cash_registers");
    expect(err.hint).toBe("Open a register first");

    const pinErr = toSalesError({ message: "Manager approval is required for negative stock" });
    expect(pinErr).toBeInstanceOf(ManagerApprovalRequiredError);
  });
});
