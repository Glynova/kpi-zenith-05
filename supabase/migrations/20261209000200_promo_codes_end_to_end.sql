-- End-to-End Subscription Promo Codes Reliability & Admin Controls
-- 1. Allow unlimited per-business redemptions when max_per_business is null.
-- 2. Record checkout_id on promo_code_redemptions with a partial unique index for webhook replay idempotency.
-- 3. Normalize legacy promo_codes.applicable_plans ('pro', 'business') to active All-Access term slugs.

ALTER TABLE public.promo_codes
  ALTER COLUMN max_per_business DROP NOT NULL;

ALTER TABLE public.promo_code_redemptions
  ADD COLUMN IF NOT EXISTS checkout_id uuid REFERENCES public.billing_checkouts(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS promo_code_redemptions_checkout_uniq
  ON public.promo_code_redemptions(checkout_id)
  WHERE checkout_id IS NOT NULL;

UPDATE public.promo_codes
   SET applicable_plans = ARRAY[
         'all_access_1m',
         'all_access_3m',
         'all_access_6m',
         'all_access_1y',
         'all_access_2y',
         'all_access_3y',
         'all_access_5y'
       ]::text[],
       updated_at = now()
 WHERE applicable_plans && ARRAY['pro', 'business']::text[]
   AND NOT (
     applicable_plans && ARRAY[
       'all_access_1m',
       'all_access_3m',
       'all_access_6m',
       'all_access_1y',
       'all_access_2y',
       'all_access_3y',
       'all_access_5y'
     ]::text[]
   );
