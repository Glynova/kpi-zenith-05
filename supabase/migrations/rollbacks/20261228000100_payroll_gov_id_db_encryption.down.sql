-- Rollback for 20261228000100_payroll_gov_id_db_encryption.sql
-- WARNING: Dropping private.payroll_encryption_keys permanently removes access to any
-- employee_government_ids rows stored with key_id = 'db-v1'. Export or rotate first.

DROP FUNCTION IF EXISTS public.reveal_employee_gov_id_db_encrypted(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.save_employee_gov_id_db_encrypted(uuid, uuid, text, text, text);
DROP FUNCTION IF EXISTS public.payroll_gov_id_db_crypto_ready(uuid);
DROP FUNCTION IF EXISTS private.get_or_create_active_payroll_key();
DROP TABLE IF EXISTS private.payroll_encryption_keys;
