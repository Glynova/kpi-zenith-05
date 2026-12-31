import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ABSENT_HISTORICAL_MIGRATION_GROUPS,
  buildReadinessReport,
  EXTRA_APP_TABLES,
  extractSchemaNamesFromTypes,
  REQUIRED_STORAGE_BUCKETS,
} from "./supabase-readiness";

describe("supabase-readiness", () => {
  it("extracts all canonical tables and RPC functions from generated types.ts", () => {
    const typesSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/integrations/supabase/types.ts"),
      "utf8",
    );
    const { tables, functions } = extractSchemaNamesFromTypes(typesSource);
    expect(tables.length).toBe(119);
    expect(tables).toContain("businesses");
    expect(tables).toContain("subscription_plans");
    expect(tables).toContain("qrph_payments");
    expect(functions.length).toBeGreaterThanOrEqual(50);
    expect(functions).toContain("create_complete_pos_sale");
  });

  it("reports missing tables, RPCs, buckets, and absent historical groups without secrets", () => {
    const report = buildReadinessReport({
      targetUrl: "https://pjbnnblwmwnijfhgqyeq.supabase.co",
      expectedTables: ["businesses", "products", ...EXTRA_APP_TABLES],
      presentTables: ["businesses", "user_gmail_connections"],
      expectedRpcs: ["create_complete_pos_sale", "is_business_member"],
      presentRpcs: ["is_business_member"],
      presentBuckets: ["product-images"],
    });

    expect(report.targetHost).toBe("pjbnnblwmwnijfhgqyeq.supabase.co");
    expect(report.tables.expectedCount).toBe(4);
    expect(report.tables.presentCount).toBe(2);
    expect(report.tables.missing).toEqual(["manual_payment_requests", "products"]);
    expect(report.rpcs.missing).toEqual(["create_complete_pos_sale"]);
    expect(report.buckets.expectedCount).toBe(REQUIRED_STORAGE_BUCKETS.length);
    expect(report.buckets.missing).toEqual(["backups"]);
    expect(report.readyForCoreApp).toBe(false);
    expect(report.absentHistoricalGroups).toEqual(ABSENT_HISTORICAL_MIGRATION_GROUPS);
  });

  it("marks readyForCoreApp true only when all expected tables and buckets exist", () => {
    const report = buildReadinessReport({
      targetUrl: "https://pjbnnblwmwnijfhgqyeq.supabase.co",
      expectedTables: ["businesses"],
      presentTables: ["businesses"],
      expectedRpcs: ["is_business_member"],
      presentRpcs: ["is_business_member"],
      presentBuckets: ["product-images", "backups"],
    });
    expect(report.readyForCoreApp).toBe(true);
  });
});
