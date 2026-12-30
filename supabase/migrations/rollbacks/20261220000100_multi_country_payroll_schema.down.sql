-- Reversible rollback for 20261220000100_multi_country_payroll_schema.sql
-- Run 20261220000200_multi_country_payroll_backfill.down.sql first if backfill ran.

DROP FUNCTION IF EXISTS public.log_gov_id_reveal(uuid, uuid, text);

DROP TRIGGER IF EXISTS trg_audit_payroll_profiles ON public.payroll_profiles;
DROP FUNCTION IF EXISTS public.audit_payroll_profiles_safe();

DROP TRIGGER IF EXISTS trg_audit_employee_government_ids ON public.employee_government_ids;
DROP FUNCTION IF EXISTS public.audit_employee_government_ids_safe();

DROP TRIGGER IF EXISTS trg_audit_legal_entities ON public.legal_entities;
DROP FUNCTION IF EXISTS public.audit_legal_entities_safe();

DROP TRIGGER IF EXISTS trg_guard_finalized_payslip_lines ON public.payslip_lines;
DROP FUNCTION IF EXISTS public.guard_finalized_payslip_lines();

DROP TABLE IF EXISTS public.payslip_lines;

ALTER TABLE public.payroll
  DROP COLUMN IF EXISTS finalized_at,
  DROP COLUMN IF EXISTS cross_border_warning,
  DROP COLUMN IF EXISTS currency_code,
  DROP COLUMN IF EXISTS employment_id,
  DROP COLUMN IF EXISTS legal_entity_id,
  DROP COLUMN IF EXISTS is_legacy;

DROP TABLE IF EXISTS public.statutory_rulesets;
DROP TABLE IF EXISTS public.employee_government_ids;
DROP TABLE IF EXISTS public.payroll_profiles;
DROP TABLE IF EXISTS public.employments;
DROP TABLE IF EXISTS public.legal_entities;
