-- Rollback migration for 20261220000500_shadow_evaluations.sql
drop function if exists public.purge_expired_shadow_evaluations(integer);
drop table if exists public.shadow_evaluations;
