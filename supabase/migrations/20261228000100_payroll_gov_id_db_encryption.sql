-- Forward migration: Database-managed automatic encryption for employee government IDs
-- Allows zero-env-setup encryption when PAYROLL_ID_* and SUPABASE_SERVICE_ROLE_KEY are absent.
--
-- Security invariants:
-- 1. Key material lives in schema `private` (no PostgREST / Data API access; revoked from
--    PUBLIC, anon, and authenticated).
-- 2. A cryptographically random 256-bit key (`db-v1`) is generated atomically on first save
--    via extensions.gen_random_bytes(32) — never hardcoded, never returned to clients.
-- 3. All public RPCs enforce authenticated membership and role IN ('owner', 'admin', 'hr').
-- 4. Plaintext is bound to `business_id|employee_id|id_type|` before AES-256 encryption and
--    verified on decryption so ciphertext cannot be swapped across rows or tenants.
-- 5. Reveal RPC writes the mandatory audit log row BEFORE decrypting.

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.payroll_encryption_keys (
  key_id text PRIMARY KEY CHECK (char_length(btrim(key_id)) BETWEEN 1 AND 32),
  key_secret text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.payroll_encryption_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.payroll_encryption_keys FROM PUBLIC, anon, authenticated;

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

CREATE OR REPLACE FUNCTION public.payroll_gov_id_db_crypto_ready(
  _business_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, extensions
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF public.business_role(_business_id)::text NOT IN ('owner', 'admin', 'hr') THEN
    RAISE EXCEPTION 'Only owner, admin, or HR roles can view or update government IDs.';
  END IF;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.payroll_gov_id_db_crypto_ready(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.payroll_gov_id_db_crypto_ready(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_employee_gov_id_db_encrypted(
  _business_id uuid,
  _employee_id uuid,
  _country_code text,
  _id_type text,
  _plaintext text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, extensions
AS $$
DECLARE
  v_country_code text := upper(btrim(COALESCE(_country_code, '')));
  v_id_type text := upper(btrim(COALESCE(_id_type, '')));
  v_clean_value text := btrim(COALESCE(_plaintext, ''));
  v_alnum text;
  v_masked text;
  v_key_id text;
  v_key_secret text;
  v_payload text;
  v_ciphertext text;
  v_row public.employee_government_ids%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF public.business_role(_business_id)::text NOT IN ('owner', 'admin', 'hr') THEN
    RAISE EXCEPTION 'Only owner, admin, or HR roles can view or update government IDs.';
  END IF;

  IF v_country_code !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'Invalid country code.';
  END IF;
  IF char_length(v_id_type) = 0 OR char_length(v_id_type) > 48 THEN
    RAISE EXCEPTION 'Invalid government ID type.';
  END IF;
  IF char_length(v_clean_value) = 0 OR char_length(v_clean_value) > 128 THEN
    RAISE EXCEPTION 'Government ID value cannot be empty.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.employees e
    WHERE e.business_id = _business_id AND e.id = _employee_id
  ) THEN
    RAISE EXCEPTION 'Employee record not found in this workspace.';
  END IF;

  v_alnum := regexp_replace(v_clean_value, '[^a-zA-Z0-9]', '', 'g');
  IF char_length(v_alnum) = 0 THEN
    v_masked := '••••';
  ELSIF char_length(v_alnum) <= 4 THEN
    v_masked := repeat('•', greatest(2, char_length(v_alnum))) || right(v_alnum, 1);
  ELSE
    v_masked := '••••' || right(v_alnum, 4);
  END IF;

  SELECT k.key_id, k.key_secret
    INTO v_key_id, v_key_secret
  FROM private.get_or_create_active_payroll_key() k;

  IF v_key_id IS NULL OR v_key_secret IS NULL THEN
    RAISE EXCEPTION 'Could not initialize database encryption key.';
  END IF;

  v_payload := _business_id::text || '|' || _employee_id::text || '|' || v_id_type || '|' || v_clean_value;
  v_ciphertext := encode(
    extensions.pgp_sym_encrypt(v_payload, v_key_secret, 'cipher-algo=aes256'),
    'base64'
  );

  INSERT INTO public.employee_government_ids (
    business_id,
    employee_id,
    country_code,
    id_type,
    ciphertext,
    key_id,
    masked_last4,
    updated_by
  )
  VALUES (
    _business_id,
    _employee_id,
    v_country_code,
    v_id_type,
    v_ciphertext,
    v_key_id,
    v_masked,
    auth.uid()
  )
  ON CONFLICT (employee_id, country_code, id_type) DO UPDATE
    SET business_id = EXCLUDED.business_id,
        ciphertext = EXCLUDED.ciphertext,
        key_id = EXCLUDED.key_id,
        masked_last4 = EXCLUDED.masked_last4,
        updated_by = EXCLUDED.updated_by,
        updated_at = now()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'country_code', v_row.country_code,
    'id_type', v_row.id_type,
    'masked_last4', v_row.masked_last4,
    'key_id', v_row.key_id,
    'updated_at', v_row.updated_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_employee_gov_id_db_encrypted(uuid, uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_employee_gov_id_db_encrypted(uuid, uuid, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.reveal_employee_gov_id_db_encrypted(
  _business_id uuid,
  _employee_id uuid,
  _country_code text,
  _id_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, extensions
AS $$
DECLARE
  v_country_code text := upper(btrim(COALESCE(_country_code, '')));
  v_id_type text := upper(btrim(COALESCE(_id_type, '')));
  v_row public.employee_government_ids%ROWTYPE;
  v_key_secret text;
  v_prefix text;
  v_decrypted text;
  v_plaintext text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF public.business_role(_business_id)::text NOT IN ('owner', 'admin', 'hr') THEN
    RAISE EXCEPTION 'Only owner, admin, or HR roles can view or update government IDs.';
  END IF;

  SELECT *
    INTO v_row
  FROM public.employee_government_ids g
  WHERE g.business_id = _business_id
    AND g.employee_id = _employee_id
    AND g.country_code = v_country_code
    AND g.id_type = v_id_type;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Government ID record not found.';
  END IF;

  SELECT k.key_secret
    INTO v_key_secret
  FROM private.payroll_encryption_keys k
  WHERE k.key_id = v_row.key_id;

  IF v_key_secret IS NULL THEN
    RAISE EXCEPTION 'Decryption key "%" not found in database keyring.', v_row.key_id;
  END IF;

  -- Mandatory audit record BEFORE decryption; aborts reveal on any failure.
  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (
    _business_id,
    auth.uid(),
    'employee_gov_id_reveal',
    'payroll',
    _employee_id::text,
    jsonb_build_object('employee_id', _employee_id, 'id_type', left(v_id_type, 48))
  );

  v_decrypted := extensions.pgp_sym_decrypt(decode(v_row.ciphertext, 'base64'), v_key_secret);
  v_prefix := _business_id::text || '|' || _employee_id::text || '|' || v_id_type || '|';

  IF left(v_decrypted, char_length(v_prefix)) <> v_prefix THEN
    RAISE EXCEPTION 'Government ID integrity check failed.';
  END IF;

  v_plaintext := substr(v_decrypted, char_length(v_prefix) + 1);

  RETURN jsonb_build_object(
    'country_code', v_row.country_code,
    'id_type', v_row.id_type,
    'plaintext', v_plaintext,
    'masked_last4', v_row.masked_last4
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reveal_employee_gov_id_db_encrypted(uuid, uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reveal_employee_gov_id_db_encrypted(uuid, uuid, text, text) TO authenticated;
