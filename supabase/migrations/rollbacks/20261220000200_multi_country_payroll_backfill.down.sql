-- Reversible rollback for 20261220000200_multi_country_payroll_backfill.sql
-- Deletes ONLY rows created by payroll_backfill_run (created_by_backfill = true).
-- Never removes business_settings.extra.staff_statutory_configs or user-created rows.

DELETE FROM public.payroll_profiles WHERE created_by_backfill = true;
DELETE FROM public.employments WHERE created_by_backfill = true;
DELETE FROM public.legal_entities WHERE created_by_backfill = true;

DROP FUNCTION IF EXISTS public.payroll_backfill_run(boolean);
