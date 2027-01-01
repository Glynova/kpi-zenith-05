import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "supabase/migrations");

function readAllMigrations(): string {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  return files.map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8")).join("\n\n");
}

function normalizeSqlExpr(expr: string): string {
  return expr
    .toLowerCase()
    .replace(/::\s*[a-z0-9_]+/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ",")
    .replace(/\s*\(\s*/g, "(")
    .replace(/\s*\)\s*/g, ")")
    .trim();
}

function collectUniqueTargets(sql: string): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  const add = (table: string, cols: string) => {
    const t = table.replace(/^public\./i, "").toLowerCase();
    const norm = normalizeSqlExpr(cols);
    if (!map.has(t)) map.set(t, new Set());
    map.get(t)!.add(norm);
  };

  // Inline PRIMARY KEY (...) and UNIQUE (...) inside CREATE TABLE blocks.
  const tableRe = /CREATE TABLE IF NOT EXISTS\s+(?:public\.)?([a-z0-9_]+)\s*\(([\s\S]*?)\n\);/gi;
  for (const m of sql.matchAll(tableRe)) {
    const table = m[1]!;
    const body = m[2]!;
    for (const line of body.split("\n")) {
      const pkCol = line.match(/^\s*([a-z0-9_"]+)\s+[^,]*\bPRIMARY KEY\b/i);
      if (pkCol && !/^\s*(PRIMARY|UNIQUE|CONSTRAINT)\b/i.test(line)) {
        add(table, pkCol[1]!.replace(/"/g, ""));
      }
      const pkBlock = line.match(/\bPRIMARY KEY\s*\(([^)]+)\)/i);
      if (pkBlock) add(table, pkBlock[1]!.replace(/"/g, ""));
      const uqBlock = line.match(/\bUNIQUE\s*\(([^)]+)\)/i);
      if (uqBlock) add(table, uqBlock[1]!.replace(/"/g, ""));
    }
  }

  // CREATE UNIQUE INDEX ... ON table (expr...)
  const idxRe =
    /CREATE\s+UNIQUE\s+INDEX(?:\s+IF\s+NOT\s+EXISTS)?\s+[a-z0-9_"]+\s+ON\s+(?:public\.)?([a-z0-9_]+)\s*\(((?:[^()]+|\([^()]*\))+)\)/gi;
  for (const m of sql.matchAll(idxRe)) {
    add(m[1]!, m[2]!.replace(/"/g, ""));
  }

  return map;
}

describe("ON CONFLICT unique index parity", () => {
  const fullSql = readAllMigrations();
  const targets = collectUniqueTargets(fullSql);

  it("defines unique indexes matching all four repaired 42P10 conflict targets", () => {
    const invKey = normalizeSqlExpr(
      "business_id, product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid)",
    );
    expect(targets.get("inventory_balances")?.has(invKey)).toBe(true);
    expect(targets.get("doc_sequences")?.has(normalizeSqlExpr("business_id, prefix, year"))).toBe(
      true,
    );
    expect(targets.get("units_of_measure")?.has(normalizeSqlExpr("business_id, code"))).toBe(true);
    expect(targets.get("user_businesses")?.has(normalizeSqlExpr("user_id, business_id"))).toBe(
      true,
    );
  });

  it("backs every public-schema ON CONFLICT (...) clause in migrations with a PK or unique index", () => {
    const missing: string[] = [];
    // Scan single SQL statements: INSERT INTO public.<table> ... ON CONFLICT (<target>)
    const insertRe =
      /INSERT\s+INTO\s+public\.([a-z0-9_]+)[^;]*?\bON\s+CONFLICT\s*\(((?:[^()]+|\([^()]*\))+)\)/gi;

    for (const m of fullSql.matchAll(insertRe)) {
      const table = m[1]!.toLowerCase();
      const rawTarget = m[2]!;
      const normTarget = normalizeSqlExpr(rawTarget);
      const tableTargets = targets.get(table);
      if (!tableTargets || !tableTargets.has(normTarget)) {
        missing.push(`${table} ON CONFLICT (${normTarget})`);
      }
    }

    expect(missing).toEqual([]);
  });

  it("deduplicates conflicts safely before creating each unique index in the repair migration", () => {
    const fixSql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, "20261231000400_fix_missing_unique_indexes.sql"),
      "utf8",
    );

    const orderedPairs: Array<[string, string]> = [
      ["DELETE FROM public.inventory_balances", "inventory_balances_uniq_idx"],
      ["DELETE FROM public.doc_sequences", "doc_sequences_business_prefix_year_uniq"],
      ["DELETE FROM public.units_of_measure", "units_of_measure_business_code_uniq"],
      ["DELETE FROM public.user_businesses", "user_businesses_user_business_uniq"],
    ];

    for (const [deleteStmt, indexName] of orderedPairs) {
      const delIdx = fixSql.indexOf(deleteStmt);
      const createIdx = fixSql.indexOf(indexName);
      expect(delIdx).toBeGreaterThan(-1);
      expect(createIdx).toBeGreaterThan(delIdx);
    }

    expect(fixSql).toContain("SUM(quantity)");
    expect(fixSql).toContain("SUM(reserved_quantity)");
    expect(fixSql).toContain("MAX(last_number)");
    expect(fixSql).toContain("IF NOT EXISTS");
  });
});
