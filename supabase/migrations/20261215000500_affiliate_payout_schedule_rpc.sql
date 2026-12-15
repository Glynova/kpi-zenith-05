-- Expose affiliate payout schedule cleanly to active partners & seed non-destructive defaults.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'platform_settings'
      AND policyname = 'partners read affiliate schedule'
  ) THEN
    CREATE POLICY "partners read affiliate schedule" ON public.platform_settings
      FOR SELECT TO authenticated
      USING (key = 'affiliate' AND public.current_partner_id() IS NOT NULL);
  END IF;
END;
$$;

-- Non-destructive merge of schedule defaults so existing custom rate/duration values stay intact.
INSERT INTO public.platform_settings (key, value)
VALUES (
  'affiliate',
  '{
    "default_commission_rate": 20,
    "default_commission_duration": "lifetime",
    "cookie_days": 30,
    "payout_cadence": "monthly",
    "payout_day": 15,
    "second_payout_day": 30,
    "payout_weekday": 5,
    "min_payout_php": 500,
    "next_payout_override": null,
    "payout_schedule_note": null
  }'::jsonb
)
ON CONFLICT (key) DO UPDATE
SET value = jsonb_strip_nulls(
  '{
    "default_commission_rate": 20,
    "default_commission_duration": "lifetime",
    "cookie_days": 30,
    "payout_cadence": "monthly",
    "payout_day": 15,
    "second_payout_day": 30,
    "payout_weekday": 5,
    "min_payout_php": 500
  }'::jsonb
) || COALESCE(public.platform_settings.value, '{}'::jsonb);

CREATE OR REPLACE FUNCTION public.get_affiliate_payout_schedule()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_build_object(
        'default_commission_rate', COALESCE((value->>'default_commission_rate')::numeric, 20),
        'default_commission_duration', COALESCE(NULLIF(value->>'default_commission_duration', ''), 'lifetime'),
        'payout_cadence', COALESCE(NULLIF(value->>'payout_cadence', ''), 'monthly'),
        'payout_day', COALESCE((value->>'payout_day')::int, 15),
        'second_payout_day', COALESCE((value->>'second_payout_day')::int, 30),
        'payout_weekday', COALESCE((value->>'payout_weekday')::int, 5),
        'min_payout_php', COALESCE((value->>'min_payout_php')::numeric, 500),
        'next_payout_override', NULLIF(value->>'next_payout_override', ''),
        'payout_schedule_note', NULLIF(value->>'payout_schedule_note', '')
      )
      FROM public.platform_settings
      WHERE key = 'affiliate'
      LIMIT 1
    ),
    jsonb_build_object(
      'default_commission_rate', 20,
      'default_commission_duration', 'lifetime',
      'payout_cadence', 'monthly',
      'payout_day', 15,
      'second_payout_day', 30,
      'payout_weekday', 5,
      'min_payout_php', 500,
      'next_payout_override', null,
      'payout_schedule_note', null
    )
  );
$$;

REVOKE ALL ON FUNCTION public.get_affiliate_payout_schedule() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_affiliate_payout_schedule() TO authenticated, service_role;
