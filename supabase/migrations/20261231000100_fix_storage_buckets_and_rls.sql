-- ============================================================================
-- Daraven ERP — Fix Supabase Storage "Bucket not found" & Tenant RLS
-- Target project: pjbnnblwmwnijfhgqyeq (https://pjbnnblwmwnijfhgqyeq.supabase.co)
--
-- Safe & idempotent: re-runnable anytime in Supabase SQL Editor.
-- Provisions both private buckets:
--   • product-images (10 MB, PNG/JPEG/JPG/WEBP/PDF for logos, avatars, items & Form 2307)
--   • backups        (50 MB, JSON/CSV/binary exports — platform admins & service_role only)
-- ============================================================================

-- 1. Create / normalize both private storage buckets
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  false,
  10485760,
  ARRAY['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'backups',
  'backups',
  false,
  52428800,
  ARRAY['application/json', 'text/csv', 'application/octet-stream']
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Tenant-scoped RLS policies for product-images (<business_id>/... UUID prefix)
DROP POLICY IF EXISTS "members read product images" ON storage.objects;
CREATE POLICY "members read product images" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_business_member(((storage.foldername(name))[1])::uuid)
  );

DROP POLICY IF EXISTS "members upload product images" ON storage.objects;
CREATE POLICY "members upload product images" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.can_write_business(((storage.foldername(name))[1])::uuid)
  );

DROP POLICY IF EXISTS "members update product images" ON storage.objects;
CREATE POLICY "members update product images" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.can_write_business(((storage.foldername(name))[1])::uuid)
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.can_write_business(((storage.foldername(name))[1])::uuid)
  );

DROP POLICY IF EXISTS "admins delete product images" ON storage.objects;
CREATE POLICY "admins delete product images" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'product-images'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_business_admin(((storage.foldername(name))[1])::uuid)
  );

-- 3. Restrict backups bucket strictly to platform admins (service_role bypasses RLS)
DROP POLICY IF EXISTS "backups readable by platform admins" ON storage.objects;
DROP POLICY IF EXISTS "backups writable by platform admins" ON storage.objects;
DROP POLICY IF EXISTS "backups updatable by platform admins" ON storage.objects;
DROP POLICY IF EXISTS "backups deletable by platform admins" ON storage.objects;

DO $$
DECLARE
  _admin_check text;
BEGIN
  IF to_regprocedure('public.is_platform_admin(uuid)') IS NOT NULL THEN
    _admin_check := 'public.is_platform_admin(auth.uid())';
  ELSIF to_regprocedure('public.is_platform_admin()') IS NOT NULL THEN
    _admin_check := 'public.is_platform_admin()';
  END IF;

  IF _admin_check IS NOT NULL THEN
    EXECUTE format(
      $p$
      CREATE POLICY "backups readable by platform admins" ON storage.objects
        FOR SELECT TO authenticated
        USING (bucket_id = 'backups' AND %s)
      $p$,
      _admin_check
    );
    EXECUTE format(
      $p$
      CREATE POLICY "backups writable by platform admins" ON storage.objects
        FOR INSERT TO authenticated
        WITH CHECK (bucket_id = 'backups' AND %s)
      $p$,
      _admin_check
    );
    EXECUTE format(
      $p$
      CREATE POLICY "backups updatable by platform admins" ON storage.objects
        FOR UPDATE TO authenticated
        USING (bucket_id = 'backups' AND %s)
        WITH CHECK (bucket_id = 'backups' AND %s)
      $p$,
      _admin_check,
      _admin_check
    );
    EXECUTE format(
      $p$
      CREATE POLICY "backups deletable by platform admins" ON storage.objects
        FOR DELETE TO authenticated
        USING (bucket_id = 'backups' AND %s)
      $p$,
      _admin_check
    );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
