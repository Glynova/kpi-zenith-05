import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

function extractBlock(text: string, marker: string): string {
  const start = text.indexOf(marker);
  if (start === -1) return "";
  const open = text.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") {
      depth--;
      if (depth === 0) return text.slice(open, i + 1);
    }
  }
  return "";
}

describe("Supabase schema parity", () => {
  const root = process.cwd();
  const typesText = fs.readFileSync(path.join(root, "src/integrations/supabase/types.ts"), "utf8");
  const tablesBlock = extractBlock(typesText, "Tables: {");
  const functionsBlock = extractBlock(typesText, "Functions: {");

  const definedTables = new Set(
    [...tablesBlock.matchAll(/^ {6}([a-z0-9_]+): \{$/gm)].map((m) => m[1]),
  );
  const definedFunctions = new Set(
    [...functionsBlock.matchAll(/^ {6}([a-z0-9_]+):/gm)].map((m) => m[1]),
  );

  it("includes every table and RPC literal referenced across src/ in generated Database types", () => {
    const srcFiles = collectSourceFiles(path.join(root, "src")).filter(
      (file) => !file.endsWith(".test.ts") && !file.endsWith(".test.tsx"),
    );
    const storageBuckets = new Set(["product-images", "backups"]);
    // Tables and views from authored migrations not yet synced into generated types
    // (handled gracefully when absent or pending DB migration application).
    const optionalTables = new Set([
      "document_tax_snapshots",
      "user_gmail_connections",
      "business_tax_profiles",
      "manual_payment_requests",
      "pos_terminal_sequences",
      "document_series",
      "sales_documents",
      "sales_document_items",
      "payments",
      // Deferred commerce webhook table (src/lib/commerce/shopify.server.ts; uncalled stub)
      "commerce_external_orders",
    ]);
    // RPCs from authored migrations not yet synced into generated types
    // (20261220000400, 20261221000200, 20261221000400, 20261222000100, 20261228000100).
    const optionalFunctions = new Set([
      "has_finalized_payslips_in_range",
      "payroll_gov_id_db_crypto_ready",
      "save_employee_gov_id_db_encrypted",
      "reveal_employee_gov_id_db_encrypted",
      "next_pos_receipt_number",
      "save_sales_invoice_draft",
      "issue_sales_invoice",
      "record_document_payment",
      "void_sales_document",
      "log_document_reprint",
      "finalize_pos_bir_document",
    ]);
    const missingTables: string[] = [];
    const missingFunctions: string[] = [];

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      for (const match of content.matchAll(/\.(?:from|from\s*<[^>]+>)\(\s*["']([^"']+)["']/g)) {
        const table = match[1];
        if (!storageBuckets.has(table) && !optionalTables.has(table) && !definedTables.has(table)) {
          missingTables.push(`${path.relative(root, file)} -> ${table}`);
        }
      }
      for (const match of content.matchAll(/(?:\.rpc|callRpc)\(\s*["']([^"']+)["']/g)) {
        const fn = match[1];
        if (!optionalFunctions.has(fn) && !definedFunctions.has(fn)) {
          missingFunctions.push(`${path.relative(root, file)} -> ${fn}`);
        }
      }
    }

    expect(missingTables).toEqual([]);
    expect(missingFunctions).toEqual([]);
  });

  it("reconciles Drizzle 0051-0056 SQL features inside supabase/migrations/", () => {
    const supabaseSql = fs
      .readdirSync(path.join(root, "supabase/migrations"))
      .filter((name) => name.endsWith(".sql"))
      .map((name) => fs.readFileSync(path.join(root, "supabase/migrations", name), "utf8"))
      .join("\n");

    const requiredSymbols = [
      "approve_negative_stock_sale",
      "validate_sale_tax_for_items",
      "create_complete_pos_sale",
      "item_unit_conversion_is_used",
      "enforce_sale_header_totals",
    ];
    for (const symbol of requiredSymbols) {
      expect(supabaseSql).toContain(symbol);
    }
  });
});
