-- Forward migration: Fix ambiguous column reference "key_id" (SQLSTATE 42702)
-- in private.get_or_create_active_payroll_key().
--
-- Root cause: RETURNS TABLE(key_id text, key_secret text) declares PL/pgSQL output
-- variables named `key_id` and `key_secret`, which collide with `ON CONFLICT (key_id)`.
-- Fix: Target the primary key constraint explicitly and alias the existence check.

CREATE OR REPLACE FUNCTION private.get_or_create_active_payroll_key()
RETURNS TABLE(key_id text, key_secret text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, extensions, public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('private.payroll_encryption_keys'));

  IF NOT EXISTS (SELECT 1 FROM private.payroll_encryption_keys k WHERE k.is_active = true) THEN
    INSERT INTO private.payroll_encryption_keys (key_id, key_secret, is_active)
    VALUES ('db-v1', encode(extensions.gen_random_bytes(32), 'base64'), true)
    ON CONFLICT ON CONSTRAINT payroll_encryption_keys_pkey DO NOTHING;
  END IF;

  RETURN QUERY
  SELECT k.key_id, k.key_secret
  FROM private.payroll_encryption_keys k
  WHERE k.is_active = true
  ORDER BY k.created_at DESC
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION private.get_or_create_active_payroll_key() FROM PUBLIC, anon, authenticated;
