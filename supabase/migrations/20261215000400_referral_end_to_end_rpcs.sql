-- End-to-end referral support: safe SECURITY DEFINER RPCs so public link resolution,
-- click tracking, business attribution, username customization, and partner referral
-- summaries work identically with or without a server-side service-role key.

ALTER TABLE public.affiliate_partners
  ADD COLUMN IF NOT EXISTS referral_slug text;

CREATE UNIQUE INDEX IF NOT EXISTS affiliate_partners_referral_slug_unique
  ON public.affiliate_partners (LOWER(referral_slug))
  WHERE referral_slug IS NOT NULL;

ALTER TABLE public.affiliate_clicks
  ADD COLUMN IF NOT EXISTS visitor_hash text,
  ADD COLUMN IF NOT EXISTS click_day date;

UPDATE public.affiliate_clicks
   SET click_day = (created_at AT TIME ZONE 'UTC')::date
 WHERE click_day IS NULL;

ALTER TABLE public.affiliate_clicks
  ALTER COLUMN click_day SET DEFAULT ((now() AT TIME ZONE 'UTC')::date),
  ALTER COLUMN click_day SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS affiliate_clicks_daily_visitor_uniq
  ON public.affiliate_clicks (partner_id, click_day, visitor_hash)
  WHERE visitor_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION public._reserved_referral_slugs()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT ARRAY[
    'index','website','pricing','terms','privacy','inventory-management-software-philippines',
    'auth','check-email','forgot-password','reset-password','signed-out','admin','affiliate',
    'invite','r','api','onboarding','setup','tour','analytics','ar-aging','attendance',
    'audit-logs','backup','batches','billing','bulk-edit','cash-drawer','cash-flow',
    'cashier-home','categories','commerce','customer-statement','customers','daily-close',
    'dashboard','employees','expenses','gift-cards','help','inventory','invoices','loyalty',
    'money','more','notifications','offline-queue','open-day','payables','payroll',
    'platform-billing','pos','print-labels','products','promos','purchase-orders',
    'receivables','recipes','reports','restock','sales','search','serials','settings',
    'stock','stock-counts','supplier-returns','suppliers','tables','tax','text-size',
    'transfers','units','upgrade','variants','wastage','assets','static','public',
    'robots.txt','sitemap.xml','site.webmanifest','favicon.ico','favicon.png',
    'apple-touch-icon.png','manifest.json','well-known','app','www','daraven',
    'login','logout','signin','sign-in','signup','sign-up','register','account',
    'accounts','partner','partners','referral','referrals','support','status',
    'health','docs','blog','about','contact','home','null','undefined'
  ]::text[];
$$;

REVOKE EXECUTE ON FUNCTION public._reserved_referral_slugs() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public._derive_base_referral_slug(_display_name text, _referral_code text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_slug text;
  v_reserved text[] := public._reserved_referral_slugs();
BEGIN
  v_slug := lower(regexp_replace(coalesce(_display_name, ''), '[^a-zA-Z0-9]+', '-', 'g'));
  v_slug := btrim(v_slug, '-');
  v_slug := left(v_slug, 30);
  v_slug := btrim(v_slug, '-');

  IF char_length(v_slug) < 3 THEN
    IF char_length(v_slug) > 0 THEN
      v_slug := left(v_slug || '-partner', 30);
    ELSE
      v_slug := lower(regexp_replace(coalesce(_referral_code, 'partner'), '[^a-zA-Z0-9]+', '-', 'g'));
      v_slug := btrim(v_slug, '-');
      IF char_length(v_slug) < 3 THEN
        v_slug := 'daraven-partner';
      END IF;
    END IF;
  END IF;

  IF v_slug = ANY(v_reserved) THEN
    v_slug := left(v_slug, 22) || '-partner';
  END IF;

  RETURN btrim(left(v_slug, 30), '-');
END;
$$;

REVOKE EXECUTE ON FUNCTION public._derive_base_referral_slug(text, text) FROM PUBLIC;

-- 1. Public referral resolution (`daraven.com/<username>` or `/r/<code>`).
--    Returns ONLY non-sensitive display handle details for active partners.
CREATE OR REPLACE FUNCTION public.resolve_public_partner_referral(
  _key text,
  _is_root boolean DEFAULT false
)
RETURNS TABLE (
  found boolean,
  partner_name text,
  referral_code text,
  referral_slug text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text := lower(btrim(regexp_replace(coalesce(_key, ''), '^@+', '')));
  v_reserved text[] := public._reserved_referral_slugs();
  rec record;
  v_resolved_slug text;
BEGIN
  IF v_key = '' THEN
    RETURN;
  END IF;

  IF COALESCE(_is_root, false) AND v_key = ANY(v_reserved) THEN
    RETURN;
  END IF;

  -- 1. Canonical referral_slug match
  SELECT p.display_name, p.referral_code, p.referral_slug, p.payout_details
    INTO rec
    FROM public.affiliate_partners p
   WHERE p.status = 'active'
     AND p.referral_slug IS NOT NULL
     AND lower(p.referral_slug) = v_key
   LIMIT 1;

  -- 2. Legacy payout_details.referral_slug match
  IF NOT FOUND THEN
    SELECT p.display_name, p.referral_code, p.referral_slug, p.payout_details
      INTO rec
      FROM public.affiliate_partners p
     WHERE p.status = 'active'
       AND lower(coalesce(p.payout_details->>'referral_slug', '')) = v_key
     LIMIT 1;
  END IF;

  -- 3. Immutable referral_code fallback (allows /r/<code> and non-reserved code lookups)
  IF NOT FOUND AND (NOT COALESCE(_is_root, false) OR NOT (v_key = ANY(v_reserved))) THEN
    SELECT p.display_name, p.referral_code, p.referral_slug, p.payout_details
      INTO rec
      FROM public.affiliate_partners p
     WHERE p.status = 'active'
       AND lower(p.referral_code) = v_key
     LIMIT 1;
  END IF;

  -- 4. Derived display_name slug fallback for unmigrated rows with empty slug
  IF NOT FOUND THEN
    SELECT p.display_name, p.referral_code, p.referral_slug, p.payout_details
      INTO rec
      FROM public.affiliate_partners p
     WHERE p.status = 'active'
       AND coalesce(nullif(btrim(p.referral_slug), ''), nullif(btrim(p.payout_details->>'referral_slug'), '')) IS NULL
       AND public._derive_base_referral_slug(p.display_name, p.referral_code) = v_key
     ORDER BY p.created_at ASC, p.id ASC
     LIMIT 1;
  END IF;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_resolved_slug := coalesce(
    nullif(lower(btrim(rec.referral_slug)), ''),
    nullif(lower(btrim(rec.payout_details->>'referral_slug')), ''),
    public._derive_base_referral_slug(rec.display_name, rec.referral_code)
  );

  RETURN QUERY SELECT true, rec.display_name, rec.referral_code, v_resolved_slug;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_public_partner_referral(text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_public_partner_referral(text, boolean) TO anon, authenticated, service_role;

-- 2. Daily-deduplicated public referral click recorder.
CREATE OR REPLACE FUNCTION public.record_partner_referral_click(
  _key text,
  _landing_path text DEFAULT NULL,
  _referrer text DEFAULT NULL,
  _visitor_hash text DEFAULT NULL
)
RETURNS TABLE (
  valid boolean,
  code text,
  slug text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_key text := lower(btrim(regexp_replace(coalesce(_key, ''), '^@+', '')));
  v_day date := (now() AT TIME ZONE 'UTC')::date;
  v_hash text := nullif(btrim(coalesce(_visitor_hash, '')), '');
  rec record;
  v_resolved_slug text;
BEGIN
  IF v_key = '' THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;

  SELECT p.id, p.display_name, p.referral_code, p.referral_slug, p.payout_details
    INTO rec
    FROM public.affiliate_partners p
   WHERE p.status = 'active'
     AND (
       lower(coalesce(p.referral_slug, '')) = v_key
       OR lower(coalesce(p.payout_details->>'referral_slug', '')) = v_key
       OR lower(p.referral_code) = v_key
       OR (
         coalesce(nullif(btrim(p.referral_slug), ''), nullif(btrim(p.payout_details->>'referral_slug'), '')) IS NULL
         AND public._derive_base_referral_slug(p.display_name, p.referral_code) = v_key
       )
     )
   ORDER BY p.created_at ASC, p.id ASC
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN QUERY SELECT false, NULL::text, NULL::text;
    RETURN;
  END IF;

  v_resolved_slug := coalesce(
    nullif(lower(btrim(rec.referral_slug)), ''),
    nullif(lower(btrim(rec.payout_details->>'referral_slug')), ''),
    public._derive_base_referral_slug(rec.display_name, rec.referral_code)
  );

  IF v_hash IS NOT NULL THEN
    BEGIN
      INSERT INTO public.affiliate_clicks (
        partner_id,
        referral_code,
        landing_path,
        referrer,
        visitor_hash,
        click_day
      )
      VALUES (
        rec.id,
        rec.referral_code,
        left(_landing_path, 300),
        left(_referrer, 500),
        left(v_hash, 128),
        v_day
      );
    EXCEPTION WHEN unique_violation THEN
      NULL;
    END;
  END IF;

  RETURN QUERY SELECT true, rec.referral_code, v_resolved_slug;
END;
$$;

REVOKE ALL ON FUNCTION public.record_partner_referral_click(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_partner_referral_click(text, text, text, text) TO anon, authenticated, service_role;

-- 3. Authenticated, membership-verified, non-self-referral attribution (first touch wins).
CREATE OR REPLACE FUNCTION public.attach_partner_referral_to_business(
  _business_id uuid,
  _code text
)
RETURNS TABLE (
  attributed boolean,
  partner_name text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_key text := lower(btrim(regexp_replace(coalesce(_code, ''), '^@+', '')));
  rec record;
BEGIN
  IF v_uid IS NULL OR NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  IF v_key = '' THEN
    RETURN QUERY SELECT false, NULL::text;
    RETURN;
  END IF;

  SELECT p.id, p.user_id, p.display_name, p.referral_code
    INTO rec
    FROM public.affiliate_partners p
   WHERE p.status = 'active'
     AND (
       lower(coalesce(p.referral_slug, '')) = v_key
       OR lower(coalesce(p.payout_details->>'referral_slug', '')) = v_key
       OR lower(p.referral_code) = v_key
       OR (
         coalesce(nullif(btrim(p.referral_slug), ''), nullif(btrim(p.payout_details->>'referral_slug'), '')) IS NULL
         AND public._derive_base_referral_slug(p.display_name, p.referral_code) = v_key
       )
     )
   ORDER BY p.created_at ASC, p.id ASC
   LIMIT 1;

  IF NOT FOUND OR rec.user_id = v_uid THEN
    RETURN QUERY SELECT false, NULL::text;
    RETURN;
  END IF;

  BEGIN
    INSERT INTO public.affiliate_referrals (
      partner_id,
      business_id,
      user_id,
      referral_code,
      attribution_source,
      status
    )
    VALUES (
      rec.id,
      _business_id,
      v_uid,
      rec.referral_code,
      'referral_link',
      'signed_up'
    )
    ON CONFLICT DO NOTHING;
  EXCEPTION WHEN unique_violation THEN
    NULL;
  END;

  RETURN QUERY SELECT true, rec.display_name;
END;
$$;

REVOKE ALL ON FUNCTION public.attach_partner_referral_to_business(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attach_partner_referral_to_business(uuid, text) TO authenticated, service_role;

-- 4. Authenticated active-partner referral slug update with global uniqueness & reserved-word checks.
CREATE OR REPLACE FUNCTION public.update_my_partner_referral_slug(_slug text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_slug text := lower(btrim(regexp_replace(coalesce(_slug, ''), '^@+', '')));
  v_reserved text[] := public._reserved_referral_slugs();
  v_partner public.affiliate_partners%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Forbidden: sign in required';
  END IF;

  SELECT *
    INTO v_partner
    FROM public.affiliate_partners p
   WHERE p.user_id = v_uid
     AND p.status = 'active'
   LIMIT 1;

  IF v_partner.id IS NULL THEN
    RAISE EXCEPTION 'Forbidden: approved affiliate partners only';
  END IF;

  IF char_length(v_slug) < 3 OR char_length(v_slug) > 30 THEN
    RAISE EXCEPTION 'Username must be 3 to 30 characters.';
  END IF;

  IF v_slug !~ '^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$' OR position('--' IN v_slug) > 0 THEN
    RAISE EXCEPTION 'Use lowercase letters, numbers, and single hyphens only.';
  END IF;

  IF v_slug = ANY(v_reserved) THEN
    RAISE EXCEPTION 'That username is reserved by Daraven. Try another one.';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.affiliate_partners p
     WHERE p.id <> v_partner.id
       AND (
         lower(coalesce(p.referral_slug, '')) = v_slug
         OR lower(coalesce(p.payout_details->>'referral_slug', '')) = v_slug
       )
  ) THEN
    RAISE EXCEPTION 'That username is already taken. Try another one.';
  END IF;

  UPDATE public.affiliate_partners
     SET referral_slug = v_slug,
         payout_details = coalesce(payout_details, '{}'::jsonb) || jsonb_build_object('referral_slug', v_slug),
         updated_at = now()
   WHERE id = v_partner.id;

  RETURN v_slug;
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_partner_referral_slug(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_partner_referral_slug(text) TO authenticated, service_role;

-- 5. Partner-scoped summary of referred businesses & subscriptions for Partner Portal screens.
CREATE OR REPLACE FUNCTION public.get_my_referred_businesses()
RETURNS TABLE (
  business_id uuid,
  business_name text,
  business_created_at timestamptz,
  sub_status text,
  plan_id uuid,
  current_period_end timestamptz,
  trial_ends_at timestamptz,
  plan_name text,
  plan_price numeric,
  plan_currency text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_partner_id uuid := public.current_partner_id();
BEGIN
  IF v_partner_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    b.id AS business_id,
    b.name AS business_name,
    b.created_at AS business_created_at,
    s.status AS sub_status,
    s.plan_id,
    s.current_period_end,
    s.trial_ends_at,
    sp.name AS plan_name,
    sp.price AS plan_price,
    sp.currency AS plan_currency
  FROM public.affiliate_referrals ar
  JOIN public.businesses b ON b.id = ar.business_id
  LEFT JOIN LATERAL (
    SELECT sub.*
      FROM public.subscriptions sub
     WHERE sub.business_id = b.id
     ORDER BY sub.created_at DESC
     LIMIT 1
  ) s ON true
  LEFT JOIN public.subscription_plans sp ON sp.id = s.plan_id
  WHERE ar.partner_id = v_partner_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_referred_businesses() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_referred_businesses() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
