-- Partner username referral links (daraven.com/<username>) alongside legacy /r/<code> links.

ALTER TABLE public.affiliate_partners
  ADD COLUMN IF NOT EXISTS referral_slug text;

-- Case-insensitive uniqueness for populated username slugs.
CREATE UNIQUE INDEX IF NOT EXISTS affiliate_partners_referral_slug_unique
  ON public.affiliate_partners (LOWER(referral_slug))
  WHERE referral_slug IS NOT NULL;

-- Backfill missing slugs deterministically from display_name while avoiding
-- reserved app routes and duplicate collisions.
DO $$
DECLARE
  rec RECORD;
  base_slug text;
  candidate text;
  suffix_num integer;
  reserved_slugs text[] := ARRAY[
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
  ];
BEGIN
  FOR rec IN
    SELECT id, display_name, referral_code
    FROM public.affiliate_partners
    WHERE referral_slug IS NULL OR btrim(referral_slug) = ''
    ORDER BY created_at ASC, id ASC
  LOOP
    base_slug := lower(regexp_replace(coalesce(rec.display_name, ''), '[^a-zA-Z0-9]+', '-', 'g'));
    base_slug := btrim(base_slug, '-');
    base_slug := left(base_slug, 30);
    base_slug := btrim(base_slug, '-');

    IF char_length(base_slug) < 3 THEN
      IF char_length(base_slug) > 0 THEN
        base_slug := left(base_slug || '-partner', 30);
      ELSE
        base_slug := lower(regexp_replace(coalesce(rec.referral_code, 'partner'), '[^a-zA-Z0-9]+', '-', 'g'));
        base_slug := btrim(base_slug, '-');
        IF char_length(base_slug) < 3 THEN
          base_slug := 'daraven-partner';
        END IF;
      END IF;
    END IF;

    IF base_slug = ANY(reserved_slugs) THEN
      base_slug := left(base_slug, 22) || '-partner';
    END IF;

    candidate := base_slug;
    suffix_num := 2;
    WHILE (
      candidate = ANY(reserved_slugs)
      OR EXISTS (
        SELECT 1
        FROM public.affiliate_partners p
        WHERE p.id <> rec.id
          AND p.referral_slug IS NOT NULL
          AND lower(p.referral_slug) = lower(candidate)
      )
    ) LOOP
      candidate := left(base_slug, 30 - char_length('-' || suffix_num::text)) || '-' || suffix_num::text;
      suffix_num := suffix_num + 1;
    END LOOP;

    UPDATE public.affiliate_partners
    SET referral_slug = candidate
    WHERE id = rec.id;
  END LOOP;
END $$;

-- Protect referral_slug from direct client updates bypassing server validation
-- and reserved-route checks. Only service-role server functions (auth.uid() IS NULL)
-- or platform admins may update referral_slug.
CREATE OR REPLACE FUNCTION public.freeze_partner_privileged_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.is_platform_admin() THEN
    RETURN NEW;
  END IF;

  NEW.status := OLD.status;
  NEW.commission_rate := OLD.commission_rate;
  NEW.commission_duration := OLD.commission_duration;
  NEW.referral_code := OLD.referral_code;
  NEW.referral_slug := OLD.referral_slug;
  NEW.application_id := OLD.application_id;
  NEW.notes := OLD.notes;
  NEW.approved_at := OLD.approved_at;
  NEW.user_id := OLD.user_id;
  RETURN NEW;
END; $$;

REVOKE EXECUTE ON FUNCTION public.freeze_partner_privileged_fields() FROM PUBLIC, anon, authenticated;
