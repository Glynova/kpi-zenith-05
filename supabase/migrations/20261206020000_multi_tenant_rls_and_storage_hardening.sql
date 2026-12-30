-- Multi-tenant RLS and Storage isolation hardening.
-- 1) Prevent invalid UUID casts on non-business Storage keys (e.g. legacy flat filenames).
-- 2) Enforce read vs write role separation on retail engagement and dining tables.

create or replace function public.storage_folder_business_id(_name text)
returns uuid
language plpgsql
immutable
set search_path = public, storage
as $$
declare
  _folders text[];
  _first text;
begin
  _folders := storage.foldername(_name);
  if _folders is null or coalesce(array_length(_folders, 1), 0) < 1 then
    return null;
  end if;
  _first := trim(_folders[1]);
  if _first ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return _first::uuid;
  end if;
  return null;
end;
$$;

drop policy if exists "product images readable by business members" on storage.objects;
create policy "product images readable by business members"
on storage.objects for select to authenticated
using (
  bucket_id = 'product-images'
  and public.storage_folder_business_id(name) is not null
  and public.is_business_member(public.storage_folder_business_id(name))
);

drop policy if exists "product images insertable by business writers" on storage.objects;
create policy "product images insertable by business writers"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'product-images'
  and public.storage_folder_business_id(name) is not null
  and public.can_write_business(public.storage_folder_business_id(name))
);

drop policy if exists "product images updatable by business writers" on storage.objects;
create policy "product images updatable by business writers"
on storage.objects for update to authenticated
using (
  bucket_id = 'product-images'
  and public.storage_folder_business_id(name) is not null
  and public.can_write_business(public.storage_folder_business_id(name))
)
with check (
  bucket_id = 'product-images'
  and public.storage_folder_business_id(name) is not null
  and public.can_write_business(public.storage_folder_business_id(name))
);

drop policy if exists "product images deletable by business writers" on storage.objects;
create policy "product images deletable by business writers"
on storage.objects for delete to authenticated
using (
  bucket_id = 'product-images'
  and public.storage_folder_business_id(name) is not null
  and public.can_write_business(public.storage_folder_business_id(name))
);

-- Replace broad FOR ALL policies with role-checked SELECT vs write policies.
do $$
declare
  _tbl text;
  _tables text[] := array[
    'loyalty_programs',
    'loyalty_ledger',
    'gift_cards',
    'gift_card_redemptions',
    'shop_promotions',
    'dining_tables'
  ];
begin
  foreach _tbl in array _tables loop
    if to_regclass(format('public.%I', _tbl)) is not null then
      execute format('drop policy if exists "Business members manage %1$s" on public.%1$I', _tbl);
      execute format('drop policy if exists "%1$s_select_member" on public.%1$I', _tbl);
      execute format('drop policy if exists "%1$s_insert_writer" on public.%1$I', _tbl);
      execute format('drop policy if exists "%1$s_update_writer" on public.%1$I', _tbl);
      execute format('drop policy if exists "%1$s_delete_writer" on public.%1$I', _tbl);

      execute format(
        'create policy "%1$s_select_member" on public.%1$I for select to authenticated using (public.is_business_member(business_id))',
        _tbl
      );
      execute format(
        'create policy "%1$s_insert_writer" on public.%1$I for insert to authenticated with check (public.can_write_business(business_id))',
        _tbl
      );
      execute format(
        'create policy "%1$s_update_writer" on public.%1$I for update to authenticated using (public.can_write_business(business_id)) with check (public.can_write_business(business_id))',
        _tbl
      );
      execute format(
        'create policy "%1$s_delete_writer" on public.%1$I for delete to authenticated using (public.can_write_business(business_id))',
        _tbl
      );
    end if;
  end loop;
end
$$;
