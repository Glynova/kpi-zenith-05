import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const BASE_MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/20261228000100_payroll_gov_id_db_encryption.sql",
);
const FIX_MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/20261228000200_fix_payroll_gov_id_key_id_ambiguity.sql",
);
const FIX_ROLLBACK_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/rollbacks/20261228000200_fix_payroll_gov_id_key_id_ambiguity.down.sql",
);

async function bootstrapDb() {
  const db = new PGlite();
  await db.exec(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated;
      END IF;
    END $$;

    CREATE SCHEMA IF NOT EXISTS extensions;
    CREATE OR REPLACE FUNCTION extensions.gen_random_bytes(len integer)
    RETURNS bytea LANGUAGE sql AS $$
      SELECT decode(repeat('ab', len), 'hex');
    $$;

    CREATE TABLE public.employee_government_ids (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      business_id uuid NOT NULL,
      employee_id uuid NOT NULL,
      country_code text NOT NULL,
      id_type text NOT NULL,
      ciphertext text NOT NULL,
      key_id text NOT NULL,
      masked_last4 text NOT NULL,
      updated_by uuid,
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (employee_id, country_code, id_type)
    );
  `);
  return db;
}

describe("payroll gov ID database encryption key_id ambiguity fix", () => {
  it("runs base and fix migrations cleanly with zero 42702 ambiguity and preserves privileges", async () => {
    const db = await bootstrapDb();
    try {
      const baseSql = fs
        .readFileSync(BASE_MIGRATION_PATH, "utf8")
        .replace(/^\s*CREATE EXTENSION IF NOT EXISTS pgcrypto.*$/m, "");
      const fixSql = fs.readFileSync(FIX_MIGRATION_PATH, "utf8");
      const rollbackSql = fs.readFileSync(FIX_ROLLBACK_PATH, "utf8");

      // 1. Fresh install path: patched base migration creates key without ambiguity.
      await db.exec(baseSql);
      const first = await db.query<{ key_id: string; key_secret: string }>(
        "SELECT * FROM private.get_or_create_active_payroll_key()",
      );
      expect(first.rows).toHaveLength(1);
      expect(first.rows[0].key_id).toBe("db-v1");
      expect(first.rows[0].key_secret.length).toBeGreaterThan(0);

      // 2. Idempotent repeat call returns the exact same active key.
      const second = await db.query<{ key_id: string; key_secret: string }>(
        "SELECT * FROM private.get_or_create_active_payroll_key()",
      );
      expect(second.rows).toEqual(first.rows);

      // 3. Reproduce pre-fix bug, confirm 42702, then verify forward fix repairs it.
      await db.exec(`
        CREATE OR REPLACE FUNCTION private.get_or_create_active_payroll_key()
        RETURNS TABLE(key_id text, key_secret text)
        LANGUAGE plpgsql
        SECURITY DEFINER
        SET search_path = private, extensions, public
        AS $$
        BEGIN
          PERFORM pg_advisory_xact_lock(hashtext('private.payroll_encryption_keys'));
          IF NOT EXISTS (SELECT 1 FROM private.payroll_encryption_keys WHERE is_active = true) THEN
            INSERT INTO private.payroll_encryption_keys (key_id, key_secret, is_active)
            VALUES ('db-v1', encode(extensions.gen_random_bytes(32), 'base64'), true)
            ON CONFLICT (key_id) DO NOTHING;
          END IF;
          RETURN QUERY
          SELECT k.key_id, k.key_secret
          FROM private.payroll_encryption_keys k
          WHERE k.is_active = true
          ORDER BY k.created_at DESC
          LIMIT 1;
        END;
        $$;
      `);
      await db.exec("DELETE FROM private.payroll_encryption_keys");
      await expect(
        db.query("SELECT * FROM private.get_or_create_active_payroll_key()"),
      ).rejects.toThrow(/ambiguous/i);

      await db.exec(fixSql);

      // Same empty table now succeeds cleanly through the fixed function.
      const afterFix = await db.query<{ key_id: string; key_secret: string }>(
        "SELECT * FROM private.get_or_create_active_payroll_key()",
      );
      expect(afterFix.rows[0].key_id).toBe("db-v1");

      // 4. Exercise ON CONFLICT ON CONSTRAINT path directly with inactive db-v1 row.
      await db.exec("UPDATE private.payroll_encryption_keys SET is_active = false");
      const onConflictRes = await db.query<{ key_id: string; key_secret: string }>(
        "SELECT * FROM private.get_or_create_active_payroll_key()",
      );
      expect(onConflictRes.rows).toHaveLength(0);

      // 5. Verify privileges remain revoked from client roles.
      const privs = await db.query<{ anon_exec: boolean; auth_exec: boolean }>(`
        SELECT
          has_function_privilege('anon', 'private.get_or_create_active_payroll_key()', 'EXECUTE') AS anon_exec,
          has_function_privilege('authenticated', 'private.get_or_create_active_payroll_key()', 'EXECUTE') AS auth_exec
      `);
      expect(privs.rows[0]).toEqual({ anon_exec: false, auth_exec: false });

      // 6. Rollback is a safe non-destructive no-op.
      await db.exec(rollbackSql);
      const countAfterRollback = await db.query<{ cnt: string }>(
        "SELECT count(*)::text AS cnt FROM private.payroll_encryption_keys",
      );
      expect(countAfterRollback.rows[0].cnt).toBe("1");
    } finally {
      await db.close();
    }
  });
});
