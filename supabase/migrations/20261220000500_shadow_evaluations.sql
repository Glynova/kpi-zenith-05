-- Forward migration: persistent, PII-free shadow_evaluations store for SHADOW -> PACK review.
-- Security model:
--   - RLS enabled: authenticated SELECT strictly limited to business owner/admin members.
--   - Zero INSERT/UPDATE/DELETE policies for authenticated or anon.
--   - Writes and retention purges execute exclusively as service_role.
--   - Strictly no names, emails, salaries, gross/net pay, or government IDs.

create table if not exists public.shadow_evaluations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  legal_entity_id uuid references public.legal_entities(id) on delete set null,
  employment_id uuid references public.employments(id) on delete set null,
  cycle_key text not null check (length(cycle_key) between 1 and 64),
  period_start date,
  period_end date not null,
  country_code text check (country_code is null or length(country_code) between 2 and 16),
  ruleset_id uuid references public.statutory_rulesets(id) on delete set null,
  ruleset_version text check (ruleset_version is null or length(ruleset_version) <= 64),
  outcome text not null check (
    outcome in (
      'compared_match',
      'compared_mismatch',
      'no_legacy_baseline',
      'timeout',
      'error',
      'blocked'
    )
  ),
  blocked_reason text check (blocked_reason is null or length(blocked_reason) <= 64),
  mismatch_count integer not null default 0 check (mismatch_count >= 0),
  mismatched_fields text[] not null default '{}',
  deltas_minor jsonb not null default '{}'::jsonb
    check (jsonb_typeof(deltas_minor) = 'object'),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_shadow_evaluations_biz_period
  on public.shadow_evaluations (business_id, period_end, cycle_key);

create index if not exists idx_shadow_evaluations_biz_entity_period
  on public.shadow_evaluations (business_id, legal_entity_id, period_end);

create index if not exists idx_shadow_evaluations_created_at
  on public.shadow_evaluations (created_at);

alter table public.shadow_evaluations enable row level security;

revoke all on public.shadow_evaluations from public, anon;
revoke insert, update, delete, truncate on public.shadow_evaluations from authenticated;
grant select on public.shadow_evaluations to authenticated;
grant select, insert, delete on public.shadow_evaluations to service_role;

drop policy if exists shadow_evaluations_owner_admin_select on public.shadow_evaluations;
create policy shadow_evaluations_owner_admin_select
  on public.shadow_evaluations
  for select
  to authenticated
  using (
    public.is_business_member(business_id)
    and public.business_role(business_id)::text in ('owner', 'admin')
  );

-- Retention purge helper (service_role only).
-- Default retention is 180 days; minimum enforced floor is 90 days for post-cutover audit evidence.
create or replace function public.purge_expired_shadow_evaluations(
  p_retention_days integer default 180
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer := 0;
begin
  if p_retention_days is null or p_retention_days < 90 then
    raise exception 'p_retention_days must be at least 90 days (got %)', p_retention_days
      using errcode = '22023';
  end if;

  delete from public.shadow_evaluations
  where created_at < now() - make_interval(days => p_retention_days);

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.purge_expired_shadow_evaluations(integer)
  from public, anon, authenticated;
grant execute on function public.purge_expired_shadow_evaluations(integer)
  to service_role;
