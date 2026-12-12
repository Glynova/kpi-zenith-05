import { describe, expect, it } from "vitest";
import { buildSlpDat, buildSlsDat } from "./slsp";

const owner = { tin: "123-456-789-000", registered_name: "Beef n Buns", rdo_code: "050" };

describe("buildSlsDat", () => {
  it("groups sales per buyer TIN and totals the header", () => {
    const r = buildSlsDat(
      owner,
      [
        { buyer_tin: "111-222-333", buyer_name: "Acme", vatable_amount: 100, vat_amount: 12 },
        { buyer_tin: "111222333", buyer_name: "Acme", vatable_amount: 50, vat_amount: 6 },
        { buyer_tin: null, vatable_amount: 999, vat_amount: 119.88 },
      ],
      "2026-10-31",
    );
    const [h, d] = r.content.trim().split("\r\n");
    expect(r.buyers).toBe(1);
    expect(r.skipped).toBe(1);
    expect(d).toContain('"111222333"');
    expect(d).toContain("0.00,0.00,150.00,18.00,123456789,10/31/2026");
    expect(h).toContain("0.00,0.00,150.00,18.00,050,10/31/2026");
  });

  it("neutralizes formula-leading buyer fields in the exported file", () => {
    const r = buildSlsDat(
      owner,
      [{ buyer_tin: "111222333", buyer_name: "=HYPERLINK(\"x\")", buyer_address: "+CMD" }],
      "2026-10-31",
    );
    expect(r.content).toContain("\"'=HYPERLINK(X)\"");
    expect(r.content).toContain("\"'+CMD\"");
  });
});

describe("buildSlpDat", () => {
  it("groups confirmed purchases per supplier TIN and skips rows without 9-digit TIN", () => {
    const r = buildSlpDat(
      owner,
      [
        {
          supplier_tin: "222-333-444-000",
          supplier_name: "Metro Flour Corp",
          supplier_address: "Manila",
          other_goods_amount: 500,
          input_vat_amount: 60,
        },
        {
          supplier_tin: "222333444",
          supplier_name: "Metro Flour Corp",
          other_goods_amount: 250,
          services_amount: 100,
          input_vat_amount: 42,
        },
        {
          supplier_tin: "123",
          supplier_name: "Incomplete Supplier",
          other_goods_amount: 999,
          input_vat_amount: 119.88,
        },
      ],
      "2026-11-30",
    );
    const [h, d] = r.content.trim().split("\r\n");
    expect(r.suppliers).toBe(1);
    expect(r.skipped).toBe(1);
    expect(h.startsWith('H,P,"123456789","BEEF N BUNS"')).toBe(true);
    expect(d).toContain('"222333444","METRO FLOUR CORP"');
    expect(d).toContain("0.00,0.00,100.00,0.00,750.00,102.00,123456789,11/30/2026");
    expect(h).toContain("0.00,0.00,100.00,0.00,750.00,102.00,0.00,050,11/30/2026,12");
  });

  it("neutralizes formula-leading supplier fields in the exported file", () => {
    const r = buildSlpDat(
      owner,
      [{ supplier_tin: "222333444", supplier_name: "@SUM(1,1)", supplier_address: "-CMD" }],
      "2026-11-30",
    );
    expect(r.content).toContain("\"'@SUM(1,1)\"");
    expect(r.content).toContain("\"'-CMD\"");
  });
});
