-- Rollback for 20261228000200_fix_payroll_gov_id_key_id_ambiguity.sql
--
-- Intentional non-destructive no-op:
-- Reverting private.get_or_create_active_payroll_key() back to `ON CONFLICT (key_id)`
-- would reintroduce SQLSTATE 42702 ("column reference key_id is ambiguous") and break
-- government ID saves. Dropping private.payroll_encryption_keys would permanently
-- destroy access to encrypted employee_government_ids rows.

SELECT 1;
