-- Repair missing unique indexes required by ON CONFLICT clauses across sale completion,
-- inventory tracking, document numbering, default business seeding, and team memberships.
-- Safe to run repeatedly: deduplicates any pre-existing conflicts before creating each index.

-- 1. public.inventory_balances
-- Matches ON CONFLICT in public.apply_inventory_movement() (triggered by complete_sale).
WITH grouped AS (
  SELECT
    business_id,
    product_id,
    COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid) AS v_key,
    COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid) AS w_key,
    (ARRAY_AGG(id ORDER BY (batch_id IS NULL) DESC, updated_at DESC, created_at DESC, id DESC))[1] AS keep_id,
    SUM(quantity) AS total_qty,
    SUM(reserved_quantity) AS total_reserved,
    CASE
      WHEN SUM(GREATEST(quantity, 0)) > 0 THEN
        SUM(GREATEST(quantity, 0) * COALESCE(average_cost, 0))
          / NULLIF(SUM(GREATEST(quantity, 0)), 0)
      ELSE
        COALESCE(
          (ARRAY_AGG(average_cost ORDER BY updated_at DESC, created_at DESC, id DESC)
            FILTER (WHERE COALESCE(average_cost, 0) > 0))[1],
          0
        )
    END AS merged_cost,
    COUNT(*) AS cnt
  FROM public.inventory_balances
  GROUP BY 1, 2, 3, 4
  HAVING COUNT(*) > 1
)
UPDATE public.inventory_balances b
   SET quantity = g.total_qty,
       reserved_quantity = g.total_reserved,
       average_cost = COALESCE(g.merged_cost, 0),
       updated_at = now()
  FROM grouped g
 WHERE b.id = g.keep_id;

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY
        business_id,
        product_id,
        COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
        COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY (batch_id IS NULL) DESC, updated_at DESC, created_at DESC, id DESC
    ) AS rn
  FROM public.inventory_balances
)
DELETE FROM public.inventory_balances b
 USING ranked r
 WHERE b.id = r.id
   AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS inventory_balances_uniq_idx
  ON public.inventory_balances (
    business_id,
    product_id,
    COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(warehouse_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

-- 2. public.doc_sequences
-- Matches ON CONFLICT (business_id, prefix, year) in public._next_doc().
WITH grouped AS (
  SELECT
    business_id,
    prefix,
    year,
    (ARRAY_AGG(id ORDER BY last_number DESC, id DESC))[1] AS keep_id,
    MAX(last_number) AS max_number,
    COUNT(*) AS cnt
  FROM public.doc_sequences
  GROUP BY 1, 2, 3
  HAVING COUNT(*) > 1
)
UPDATE public.doc_sequences d
   SET last_number = g.max_number
  FROM grouped g
 WHERE d.id = g.keep_id;

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY business_id, prefix, year
      ORDER BY last_number DESC, id DESC
    ) AS rn
  FROM public.doc_sequences
)
DELETE FROM public.doc_sequences d
 USING ranked r
 WHERE d.id = r.id
   AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS doc_sequences_business_prefix_year_uniq
  ON public.doc_sequences (business_id, prefix, year);

-- 3. public.units_of_measure
-- Matches ON CONFLICT (business_id, code) in public.seed_business_defaults().
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY business_id, code
      ORDER BY is_base DESC, created_at ASC, id ASC
    ) AS rn
  FROM public.units_of_measure
)
DELETE FROM public.units_of_measure u
 USING ranked r
 WHERE u.id = r.id
   AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS units_of_measure_business_code_uniq
  ON public.units_of_measure (business_id, code);

-- 4. public.user_businesses
-- Matches ON CONFLICT (user_id, business_id) in team invitation acceptance.
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY user_id, business_id
      ORDER BY
        CASE WHEN status = 'active' THEN 0 ELSE 1 END,
        CASE role::text
          WHEN 'owner' THEN 1
          WHEN 'admin' THEN 2
          WHEN 'manager' THEN 3
          WHEN 'accountant' THEN 4
          WHEN 'inventory_clerk' THEN 5
          WHEN 'cashier' THEN 6
          WHEN 'auditor' THEN 7
          ELSE 8
        END,
        created_at ASC,
        id ASC
    ) AS rn
  FROM public.user_businesses
)
DELETE FROM public.user_businesses ub
 USING ranked r
 WHERE ub.id = r.id
   AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS user_businesses_user_business_uniq
  ON public.user_businesses (user_id, business_id);

NOTIFY pgrst, 'reload schema';
