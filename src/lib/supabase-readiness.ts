/**
 * Non-secret schema, storage bucket, and RPC readiness inventory for Daraven ERP.
 * Safe for CLI diagnostics and unit tests; never returns row data or secret values.
 */

export const REQUIRED_STORAGE_BUCKETS = ["product-images", "backups"] as const;

export const EXTRA_APP_TABLES = ["user_gmail_connections", "manual_payment_requests"] as const;

export const ABSENT_HISTORICAL_MIGRATION_GROUPS = [
  {
    prefix: "20261220*",
    area: "Payroll statutory schema & backfill RPCs",
    examples: ["has_finalized_payslips_in_range", "payroll_backfill_run"],
  },
  {
    prefix: "20261221*",
    area: "BIR CAS sales invoicing RPCs & tables",
    examples: [
      "save_sales_invoice_draft",
      "issue_sales_invoice",
      "record_document_payment",
      "void_sales_document",
      "log_document_reprint",
      "finalize_pos_bir_document",
    ],
  },
  {
    prefix: "20261222*",
    area: "ERP terminal & document sequence RPCs",
    examples: ["next_pos_receipt_number", "pos_terminal_sequences", "document_series"],
  },
  {
    prefix: "20261228*",
    area: "Payroll DB gov-ID encryption RPCs",
    examples: [
      "payroll_gov_id_db_crypto_ready",
      "save_employee_gov_id_db_encrypted",
      "reveal_employee_gov_id_db_encrypted",
    ],
  },
] as const;

export const CORE_CHECK_RPCS = [
  "is_business_member",
  "is_business_admin",
  "can_write_business",
  "is_platform_admin",
  "create_complete_pos_sale",
  "create_sale",
  "approve_negative_stock_sale",
  "validate_sale_tax_for_items",
  "item_unit_conversion_is_used",
  "enforce_sale_header_totals",
  "apply_qrph_payment",
  "close_day_z",
  "close_register",
  "void_sale",
  "confirm_goods_receipt",
  "produce_made_from",
  "get_plan_entitlements",
  "get_affiliate_payout_schedule",
  "resolve_public_partner_referral",
] as const;

export type ReadinessDiff = {
  expectedCount: number;
  presentCount: number;
  missing: string[];
};

export type SupabaseReadinessReport = {
  checkedAt: string;
  targetHost: string | null;
  tables: ReadinessDiff;
  rpcs: ReadinessDiff;
  buckets: ReadinessDiff;
  absentHistoricalGroups: typeof ABSENT_HISTORICAL_MIGRATION_GROUPS;
  readyForCoreApp: boolean;
};

/**
 * Extracts table names and RPC function names from `src/integrations/supabase/types.ts` text.
 */
export function extractSchemaNamesFromTypes(typesSource: string): {
  tables: string[];
  functions: string[];
} {
  const extractBlock = (marker: string): string => {
    const start = typesSource.indexOf(marker);
    if (start === -1) return "";
    const open = typesSource.indexOf("{", start);
    if (open === -1) return "";
    let depth = 0;
    for (let i = open; i < typesSource.length; i++) {
      if (typesSource[i] === "{") depth++;
      else if (typesSource[i] === "}") {
        depth--;
        if (depth === 0) return typesSource.slice(open, i + 1);
      }
    }
    return "";
  };

  const tablesBlock = extractBlock("Tables: {");
  const functionsBlock = extractBlock("Functions: {");

  const tables = [...tablesBlock.matchAll(/^ {6}([a-z0-9_]+): \{$/gm)].map((m) => m[1]);
  const functions = [...functionsBlock.matchAll(/^ {6}([a-z0-9_]+): \{$/gm)].map((m) => m[1]);

  return { tables, functions };
}

/**
 * Compares expected tables, RPCs, and storage buckets against sets discovered from the live target.
 */
export function buildReadinessReport(input: {
  targetUrl: string | null;
  expectedTables: readonly string[];
  presentTables: Iterable<string>;
  expectedRpcs: readonly string[];
  presentRpcs: Iterable<string>;
  presentBuckets: Iterable<string>;
}): SupabaseReadinessReport {
  const presentTableSet = new Set(input.presentTables);
  const presentRpcSet = new Set(input.presentRpcs);
  const presentBucketSet = new Set(input.presentBuckets);

  const uniqueTables = [...new Set(input.expectedTables)].sort();
  const uniqueRpcs = [...new Set(input.expectedRpcs)].sort();
  const uniqueBuckets = [...REQUIRED_STORAGE_BUCKETS];

  const missingTables = uniqueTables.filter((t) => !presentTableSet.has(t));
  const missingRpcs = uniqueRpcs.filter((fn) => !presentRpcSet.has(fn));
  const missingBuckets = uniqueBuckets.filter((b) => !presentBucketSet.has(b));

  let targetHost: string | null = null;
  if (input.targetUrl) {
    try {
      targetHost = new URL(input.targetUrl).host;
    } catch {
      targetHost = null;
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    targetHost,
    tables: {
      expectedCount: uniqueTables.length,
      presentCount: uniqueTables.length - missingTables.length,
      missing: missingTables,
    },
    rpcs: {
      expectedCount: uniqueRpcs.length,
      presentCount: uniqueRpcs.length - missingRpcs.length,
      missing: missingRpcs,
    },
    buckets: {
      expectedCount: uniqueBuckets.length,
      presentCount: uniqueBuckets.length - missingBuckets.length,
      missing: missingBuckets,
    },
    absentHistoricalGroups: ABSENT_HISTORICAL_MIGRATION_GROUPS,
    readyForCoreApp: missingTables.length === 0 && missingBuckets.length === 0,
  };
}
