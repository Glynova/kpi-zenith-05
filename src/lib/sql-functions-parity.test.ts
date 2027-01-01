import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "supabase/migrations");

// Known legacy/test-only names not required at runtime in production migrations.
const IGNORED_REFERENCES = new Set([
  "_qa_as_user",
  "_qa_run",
  "create_complete_pos_sale_legacy",
  "create_sale",
]);

function readAllMigrations(): string {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8"))
    .join("\n\n");
}

describe("SQL helper function parity", () => {
  const fullSql = readAllMigrations();
  const migrationSql = fs.readFileSync(
    path.join(MIGRATIONS_DIR, "20261231000500_restore_core_helper_functions.sql"),
    "utf8",
  );

  it("defines all 9 core helper functions and both next_doc_number overloads with pinned search_path", () => {
    const requiredSignatures = [
      "FUNCTION public.capability_enabled(_business_id uuid, _key text)",
      "FUNCTION public.require_capability(_business_id uuid, _key text, _label text)",
      "FUNCTION public.movement_sign(_type text)",
      "FUNCTION public.payment_terms_days(_terms text)",
      "FUNCTION public.next_doc_number(_business_id uuid, _prefix text)",
      "FUNCTION public.next_doc_number(",
      "FUNCTION public.can_manage_sensitive(_business_id uuid)",
      "FUNCTION public.log_audit_event(",
      "FUNCTION public.notify_business(",
      "FUNCTION public.sale_line_totals(",
    ];

    for (const sig of requiredSignatures) {
      expect(migrationSql).toContain(sig);
    }

    expect(migrationSql).toContain("SET search_path TO 'public'");
    expect(migrationSql).toContain("FROM PUBLIC, anon");
    expect(migrationSql).toContain("NOTIFY pgrst, 'reload schema'");
    // Permissive default when no business_settings row exists yet.
    expect(migrationSql).toMatch(/IF bs\.business_id IS NULL THEN[\s\S]*?RETURN true;/);
  });

  it("ensures every public.<fn>() call across supabase/migrations is defined", () => {
    const definedFunctions = new Set<string>();
    for (const m of fullSql.matchAll(
      /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.([a-z0-9_]+)\s*\(/gi,
    )) {
      definedFunctions.add(m[1]!.toLowerCase());
    }

    const tables = new Set<string>();
    for (const m of fullSql.matchAll(
      /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+public\.([a-z0-9_]+)/gi,
    )) {
      tables.add(m[1]!.toLowerCase());
    }

    const missing = new Set<string>();
    for (const m of fullSql.matchAll(/\bpublic\.([a-z0-9_]+)\s*\(/gi)) {
      const name = m[1]!.toLowerCase();
      if (definedFunctions.has(name) || tables.has(name) || IGNORED_REFERENCES.has(name)) continue;
      missing.add(name);
    }

    expect([...missing].sort()).toEqual([]);
  });
});
