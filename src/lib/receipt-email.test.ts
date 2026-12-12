import { describe, expect, it } from "vitest";

import { isReceiptEmailAuthorized } from "./receipt-email";

describe("isReceiptEmailAuthorized", () => {
  it("allows a cashier to send a receipt to the customer's saved email", () => {
    expect(isReceiptEmailAuthorized("cashier", "buyer@example.com", " BUYER@example.com ")).toBe(
      true,
    );
  });

  it("rejects other recipients and roles without receipt access", () => {
    expect(isReceiptEmailAuthorized("cashier", "buyer@example.com", "other@example.com")).toBe(
      false,
    );
    expect(isReceiptEmailAuthorized("inventory_staff", "buyer@example.com", "buyer@example.com")).toBe(
      false,
    );
  });
});