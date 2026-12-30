import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../drizzle/migrations/0057_harden_selected_tenant_access.sql", import.meta.url),
  "utf8",
);

function functionSql(name: string): string {
  const start = migration.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  if (start < 0) throw new Error(`Missing function definition: ${name}`);
  const end = migration.indexOf("$function$;", start);
  if (end < 0) throw new Error(`Incomplete function definition: ${name}`);
  return migration.slice(start, end + "$function$;".length);
}

function policySql(name: string): string {
  const start = migration.indexOf(`CREATE POLICY "${name}"`);
  if (start < 0) throw new Error(`Missing policy definition: ${name}`);
  const end = migration.indexOf(";", start);
  if (end < 0) throw new Error(`Incomplete policy definition: ${name}`);
  return migration.slice(start, end + 1);
}

describe("selected security migration", () => {
  it("limits business reads to active members", () => {
    const policy = policySql("members read business");
    expect(policy).toContain("USING (public.is_business_member(id))");
    expect(policy).not.toContain("created_by");
  });

  it("limits invoice reads to active members with the invoice entitlement", () => {
    const policy = policySql("members read");
    expect(policy).toContain("public.is_business_member(business_id)");
    expect(policy).toContain("public.business_has_feature(business_id, 'invoices')");
  });

  it("scopes business helper results to active members", () => {
    for (const name of [
      "business_today",
      "business_has_costed_stock",
      "business_has_feature",
      "capability_enabled",
    ]) {
      expect(functionSql(name)).toContain("public.is_business_member(_business_id)");
    }
  });

  it("gates receivables aging on the paid receivables entitlement", () => {
    expect(functionSql("ar_aging")).toContain("public.business_has_feature(_business_id, 'ar_ap')");
  });

  it("keeps returns and receivable changes within one business", () => {
    const fn = functionSql("post_sales_return");
    expect(fn).toContain("original_sale.business_id = r.business_id");
    expect(fn).toContain("ar.business_id = r.business_id");
  });

  it("binds transferred batches to their source business and product", () => {
    const fn = functionSql("create_stock_transfer");
    expect(fn).toContain("b.business_id = _source_business_id");
    expect(fn).toContain("b.product_id = _pid");
  });

  it("limits recipe-cost changes to sensitive-role members", () => {
    for (const name of [
      "Writers insert bundle components",
      "Writers update bundle components",
      "Writers delete bundle components",
    ]) {
      expect(policySql(name)).toContain("public.can_manage_sensitive(business_id)");
    }
  });
});
