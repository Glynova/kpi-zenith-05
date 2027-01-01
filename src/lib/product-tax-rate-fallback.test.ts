import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/20261231000600_fix_product_tax_rate_fallback.sql",
);

function simulateExpectedTax(params: {
  taxable: number;
  productTaxRate: number | null;
  shopTaxRate: number | null;
  saleItemTaxType?: string | null;
  productTaxType?: string | null;
}): number {
  const effectiveType = (
    params.saleItemTaxType?.trim() ||
    params.productTaxType?.trim() ||
    "VAT"
  ).toUpperCase();
  const isExempt = ["VAT_EXEMPT", "ZERO_RATED", "NON_VAT", "EXEMPT"].includes(effectiveType);
  const effectiveRate = isExempt
    ? 0
    : Math.max(
        params.productTaxRate && params.productTaxRate !== 0
          ? params.productTaxRate
          : (params.shopTaxRate ?? 0),
        0,
      );
  return Math.round(params.taxable * effectiveRate) / 100;
}

describe("product tax-rate fallback migration", () => {
  const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

  it("replaces validate_sale_tax_for_items with default-zero fallback and exempt guard", () => {
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.validate_sale_tax_for_items(");
    expect(sql).toContain("SET search_path TO 'public'");
    expect(sql).toContain("NULLIF(p.tax_rate, 0), bs.tax_rate, 0");
    expect(sql).toContain("IN ('VAT_EXEMPT', 'ZERO_RATED', 'NON_VAT', 'EXEMPT') THEN 0");
    expect(sql).toContain("FROM PUBLIC, anon, authenticated");
    expect(sql).toContain("NOTIFY pgrst, 'reload schema'");
  });

  it("backfills only taxable products with rate 0 when the business has a positive tax rate", () => {
    expect(sql).toContain("UPDATE public.products p");
    expect(sql).toContain("SET tax_rate = bs.tax_rate");
    expect(sql).toContain("AND COALESCE(bs.tax_rate, 0) > 0");
    expect(sql).toContain("AND COALESCE(p.tax_rate, 0) = 0");
    expect(sql).toContain("NOT IN ('VAT_EXEMPT', 'ZERO_RATED', 'NON_VAT', 'EXEMPT')");
  });

  it("matches the reported 32.00 @ 8.25% = 2.64 case and keeps exempt/custom rates exact", () => {
    expect(
      simulateExpectedTax({
        taxable: 32,
        productTaxRate: 0,
        shopTaxRate: 8.25,
        productTaxType: "VAT",
      }),
    ).toBe(2.64);
    expect(
      simulateExpectedTax({
        taxable: 32,
        productTaxRate: 0,
        shopTaxRate: 8.25,
        saleItemTaxType: "VAT_EXEMPT",
        productTaxType: "VAT",
      }),
    ).toBe(0);
    expect(
      simulateExpectedTax({
        taxable: 32,
        productTaxRate: 0,
        shopTaxRate: 8.25,
        productTaxType: "ZERO_RATED",
      }),
    ).toBe(0);
    expect(
      simulateExpectedTax({
        taxable: 100,
        productTaxRate: 5,
        shopTaxRate: 12,
        productTaxType: "VAT",
      }),
    ).toBe(5);
  });
});
