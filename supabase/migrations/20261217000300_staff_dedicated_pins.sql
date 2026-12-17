-- Dedicated per-staff 4-to-6 digit numeric PINs, rate-limited verification,
-- unified POS / negative-stock / discount overrides, and audit logging.

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.staff_pin_credentials (
  employee_id uuid PRIMARY KEY REFERENCES public.employees(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  pin_hash text NOT NULL,
  pin_digest text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  UNIQUE (business_id, pin_digest)
);

CREATE INDEX IF NOT EXISTS staff_pin_credentials_business_idx
  ON public.staff_pin_credentials (business_id);

CREATE TABLE IF NOT EXISTS public.staff_pin_attempts (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  attempted_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  PRIMARY KEY (business_id, attempted_by)
);

ALTER TABLE public.staff_pin_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_pin_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.staff_pin_credentials, public.staff_pin_attempts
  FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.staff_pin_credentials, public.staff_pin_attempts
  TO service_role;

CREATE OR REPLACE FUNCTION public.get_staff_pin_statuses(_business_id uuid)
RETURNS TABLE (
  employee_id uuid,
  has_pin boolean,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'You must be an active member of this business';
  END IF;

  RETURN QUERY
  SELECT e.id AS employee_id,
         (c.employee_id IS NOT NULL) AS has_pin,
         c.updated_at
    FROM public.employees e
    LEFT JOIN public.staff_pin_credentials c
      ON c.employee_id = e.id
     AND c.business_id = _business_id
   WHERE e.business_id = _business_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_staff_pin_statuses(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_staff_pin_statuses(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_staff_pin(
  _business_id uuid,
  _employee_id uuid,
  _pin text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_clean_pin text := NULLIF(btrim(COALESCE(_pin, '')), '');
  v_digest text;
  v_emp record;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'You must be an active member of this business';
  END IF;

  IF NOT public.can_manage_sensitive(_business_id)
     AND public.business_role(_business_id)::text NOT IN ('owner', 'admin', 'manager', 'hr') THEN
    RAISE EXCEPTION 'Only an owner, admin, manager, or HR can set staff PINs';
  END IF;

  SELECT id, full_name
    INTO v_emp
    FROM public.employees
   WHERE id = _employee_id
     AND business_id = _business_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff member does not belong to this business';
  END IF;

  IF v_clean_pin IS NULL THEN
    DELETE FROM public.staff_pin_credentials
     WHERE business_id = _business_id
       AND employee_id = _employee_id;

    INSERT INTO public.audit_logs
      (business_id, user_id, user_email, action, module, record_id, new_value)
    VALUES (
      _business_id,
      auth.uid(),
      (SELECT email FROM auth.users WHERE id = auth.uid()),
      'staff_pin_cleared',
      'employees',
      _employee_id::text,
      jsonb_build_object('employee_name', v_emp.full_name, 'has_pin', false)
    );

    RETURN jsonb_build_object('employee_id', _employee_id, 'has_pin', false);
  END IF;

  IF v_clean_pin !~ '^[0-9]{4,6}$' THEN
    RAISE EXCEPTION 'PIN must contain 4 to 6 numeric digits';
  END IF;

  v_digest := encode(extensions.digest(_business_id::text || ':' || v_clean_pin, 'sha256'), 'hex');

  IF EXISTS (
    SELECT 1
      FROM public.staff_pin_credentials c
     WHERE c.business_id = _business_id
       AND c.pin_digest = v_digest
       AND c.employee_id <> _employee_id
  ) THEN
    RAISE EXCEPTION 'This PIN is already assigned to another staff member';
  END IF;

  INSERT INTO public.staff_pin_credentials (
    employee_id, business_id, pin_hash, pin_digest, updated_at, updated_by
  ) VALUES (
    _employee_id,
    _business_id,
    extensions.crypt(v_clean_pin, extensions.gen_salt('bf', 12)),
    v_digest,
    now(),
    auth.uid()
  )
  ON CONFLICT (employee_id) DO UPDATE
    SET business_id = EXCLUDED.business_id,
        pin_hash = EXCLUDED.pin_hash,
        pin_digest = EXCLUDED.pin_digest,
        updated_at = now(),
        updated_by = auth.uid();

  INSERT INTO public.audit_logs
    (business_id, user_id, user_email, action, module, record_id, new_value)
  VALUES (
    _business_id,
    auth.uid(),
    (SELECT email FROM auth.users WHERE id = auth.uid()),
    'staff_pin_updated',
    'employees',
    _employee_id::text,
    jsonb_build_object('employee_name', v_emp.full_name, 'has_pin', true)
  );

  RETURN jsonb_build_object('employee_id', _employee_id, 'has_pin', true);
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'This PIN is already assigned to another staff member';
END;
$$;

REVOKE ALL ON FUNCTION public.set_staff_pin(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_staff_pin(uuid, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.verify_staff_pin(
  _business_id uuid,
  _pin text,
  _required_roles text[] DEFAULT NULL,
  _employee_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_clean_pin text := NULLIF(btrim(COALESCE(_pin, '')), '');
  v_attempt public.staff_pin_attempts%ROWTYPE;
  v_match record;
  v_norm_role text;
  v_member_role text;
  v_allowed boolean := true;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_business_member(_business_id) THEN
    RAISE EXCEPTION 'You must be an active member of this business';
  END IF;

  INSERT INTO public.staff_pin_attempts (business_id, attempted_by)
  VALUES (_business_id, auth.uid())
  ON CONFLICT DO NOTHING;

  SELECT *
    INTO v_attempt
    FROM public.staff_pin_attempts
   WHERE business_id = _business_id
     AND attempted_by = auth.uid()
   FOR UPDATE;

  IF v_attempt.locked_until IS NOT NULL AND v_attempt.locked_until > now() THEN
    RETURN jsonb_build_object(
      'verified', false,
      'message', 'PIN attempts are temporarily locked. Try again later.'
    );
  END IF;

  IF v_clean_pin IS NULL OR v_clean_pin !~ '^[0-9]{4,6}$' THEN
    RETURN jsonb_build_object('verified', false, 'message', 'PIN must be 4 to 6 digits');
  END IF;

  SELECT e.id AS employee_id,
         e.full_name,
         e.position,
         e.user_id
    INTO v_match
    FROM public.staff_pin_credentials c
    JOIN public.employees e
      ON e.id = c.employee_id
     AND e.business_id = c.business_id
   WHERE c.business_id = _business_id
     AND e.status = 'active'
     AND (_employee_id IS NULL OR e.id = _employee_id)
     AND c.pin_hash = extensions.crypt(v_clean_pin, c.pin_hash)
   LIMIT 1;

  IF NOT FOUND THEN
    UPDATE public.staff_pin_attempts
       SET failed_attempts = CASE
             WHEN failed_attempts + 1 >= 5 THEN 0
             ELSE failed_attempts + 1
           END,
           locked_until = CASE
             WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
             ELSE NULL
           END
     WHERE business_id = _business_id
       AND attempted_by = auth.uid();

    RETURN jsonb_build_object(
      'verified', false,
      'message', CASE
        WHEN _employee_id IS NOT NULL THEN 'Incorrect PIN for this staff member'
        ELSE 'Invalid staff PIN'
      END
    );
  END IF;

  UPDATE public.staff_pin_attempts
     SET failed_attempts = 0,
         locked_until = NULL
   WHERE business_id = _business_id
     AND attempted_by = auth.uid();

  v_norm_role := CASE
    WHEN lower(COALESCE(v_match.position, '')) LIKE '%owner%' THEN 'Owner'
    WHEN lower(COALESCE(v_match.position, '')) LIKE '%manager%'
      OR lower(COALESCE(v_match.position, '')) LIKE '%admin%'
      OR lower(COALESCE(v_match.position, '')) LIKE '%supervisor%' THEN 'Manager'
    WHEN lower(COALESCE(v_match.position, '')) LIKE '%stock%'
      OR lower(COALESCE(v_match.position, '')) LIKE '%warehouse%'
      OR lower(COALESCE(v_match.position, '')) LIKE '%inventory%' THEN 'Stock person'
    ELSE 'Cashier'
  END;

  IF v_match.user_id IS NOT NULL THEN
    SELECT ub.role::text
      INTO v_member_role
      FROM public.user_businesses ub
     WHERE ub.business_id = _business_id
       AND ub.user_id = v_match.user_id
       AND ub.status = 'active'
     LIMIT 1;
  END IF;

  IF _required_roles IS NOT NULL AND array_length(_required_roles, 1) > 0 THEN
    v_allowed := EXISTS (
      SELECT 1
        FROM unnest(_required_roles) AS r(val)
       WHERE lower(val) = lower(v_norm_role)
          OR (v_member_role IS NOT NULL AND lower(val) = lower(v_member_role))
    );
    IF NOT v_allowed THEN
      RETURN jsonb_build_object(
        'verified', false,
        'employee_id', v_match.employee_id,
        'full_name', v_match.full_name,
        'role', v_norm_role,
        'message', 'A Manager or Owner PIN is required for this approval'
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'verified', true,
    'employee_id', v_match.employee_id,
    'full_name', v_match.full_name,
    'role', v_norm_role,
    'position', COALESCE(v_match.position, v_norm_role)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_staff_pin(uuid, text, text[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_staff_pin(uuid, text, text[], uuid) TO authenticated;

-- Allow 4 to 6 digits in Inventory Settings manager approval PIN as well
CREATE OR REPLACE FUNCTION public.set_negative_stock_pin(_business_id uuid, _pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
      FROM public.user_businesses ub
     WHERE ub.business_id = _business_id
       AND ub.user_id = auth.uid()
       AND ub.status = 'active'
  ) THEN
    RAISE EXCEPTION 'You must be an active member of this business to set an approval PIN';
  END IF;

  IF public.business_role(_business_id)::text NOT IN ('owner', 'admin', 'manager') THEN
    RAISE EXCEPTION 'Only an owner, admin or manager can set an approval PIN';
  END IF;

  IF _pin IS NULL OR _pin !~ '^[0-9]{4,6}$' THEN
    RAISE EXCEPTION 'PIN must contain 4 to 6 digits';
  END IF;

  INSERT INTO public.negative_stock_pin_credentials (business_id, user_id, pin_hash)
  VALUES (_business_id, auth.uid(), extensions.crypt(_pin, extensions.gen_salt('bf', 12)))
  ON CONFLICT (business_id, user_id) DO UPDATE
    SET pin_hash = EXCLUDED.pin_hash, updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.set_negative_stock_pin(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_negative_stock_pin(uuid, text) TO authenticated;

-- Allow negative stock approvals using either Inventory Settings manager PIN or any
-- Owner/Manager staff member's dedicated 4-6 digit PIN.
CREATE OR REPLACE FUNCTION public.approve_negative_stock_sale(_sale_id uuid, _pin text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  s public.sales%ROWTYPE;
  bs public.business_settings%ROWTYPE;
  attempt public.negative_stock_pin_attempts%ROWTYPE;
  approver uuid;
  approver_employee_id uuid;
  seller_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in before requesting approval';
  END IF;

  SELECT * INTO s FROM public.sales WHERE id = _sale_id FOR UPDATE;
  IF s.id IS NULL OR NOT public.can_write_business(s.business_id) THEN
    RAISE EXCEPTION 'Sale not found or not permitted';
  END IF;
  IF s.inventory_posted OR s.status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'Only an unposted draft sale can be approved';
  END IF;

  SELECT * INTO bs
    FROM public.business_settings
   WHERE business_id = s.business_id;
  seller_role := public.business_role(s.business_id)::text;

  IF NOT COALESCE(bs.negative_stock_requires_approval, false)
     OR (
       NOT COALESCE(bs.allow_negative_stock, false)
       AND NOT EXISTS (
         SELECT 1
           FROM public.sale_items si
           JOIN public.products p
             ON p.id = si.product_id AND p.business_id = s.business_id
          WHERE si.sale_id = s.id AND p.negative_stock_mode = 'allow'
       )
     ) THEN
    RETURN jsonb_build_object('approved', false, 'message', 'Negative-stock approval is not enabled');
  END IF;

  IF NOT (seller_role = ANY(bs.negative_stock_allowed_roles)) THEN
    RETURN jsonb_build_object(
      'approved', false,
      'message', 'Your role is not allowed to sell into negative stock'
    );
  END IF;

  INSERT INTO public.negative_stock_pin_attempts (business_id, attempted_by)
  VALUES (s.business_id, auth.uid())
  ON CONFLICT DO NOTHING;

  SELECT * INTO attempt
    FROM public.negative_stock_pin_attempts
   WHERE business_id = s.business_id
     AND attempted_by = auth.uid()
   FOR UPDATE;

  IF attempt.locked_until IS NOT NULL AND attempt.locked_until > now() THEN
    RETURN jsonb_build_object('approved', false, 'message', 'PIN attempts are temporarily locked');
  END IF;

  SELECT c.user_id INTO approver
    FROM public.negative_stock_pin_credentials c
    JOIN public.user_businesses ub
      ON ub.business_id = c.business_id
     AND ub.user_id = c.user_id
     AND ub.status = 'active'
   WHERE c.business_id = s.business_id
     AND ub.role::text IN ('owner', 'admin', 'manager')
     AND c.pin_hash = extensions.crypt(COALESCE(_pin, ''), c.pin_hash)
   ORDER BY CASE ub.role::text WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END
   LIMIT 1;

  IF approver IS NULL THEN
    SELECT COALESCE(e.user_id, auth.uid()), e.id
      INTO approver, approver_employee_id
      FROM public.staff_pin_credentials sc
      JOIN public.employees e
        ON e.id = sc.employee_id
       AND e.business_id = sc.business_id
     WHERE sc.business_id = s.business_id
       AND e.status = 'active'
       AND sc.pin_hash = extensions.crypt(COALESCE(_pin, ''), sc.pin_hash)
       AND (
         lower(COALESCE(e.position, '')) LIKE '%owner%'
         OR lower(COALESCE(e.position, '')) LIKE '%manager%'
         OR lower(COALESCE(e.position, '')) LIKE '%admin%'
         OR EXISTS (
           SELECT 1
             FROM public.user_businesses ub
            WHERE ub.business_id = s.business_id
              AND ub.user_id = e.user_id
              AND ub.status = 'active'
              AND ub.role::text IN ('owner', 'admin', 'manager')
         )
       )
     LIMIT 1;
  END IF;

  IF approver IS NULL THEN
    UPDATE public.negative_stock_pin_attempts
       SET failed_attempts = failed_attempts + 1,
           locked_until = CASE
             WHEN failed_attempts + 1 >= 5 THEN now() + interval '15 minutes'
             ELSE NULL
           END
     WHERE business_id = s.business_id
       AND attempted_by = auth.uid();
    RETURN jsonb_build_object('approved', false, 'message', 'Invalid manager PIN');
  END IF;

  UPDATE public.negative_stock_pin_attempts
     SET failed_attempts = 0, locked_until = NULL
   WHERE business_id = s.business_id
     AND attempted_by = auth.uid();

  INSERT INTO public.negative_stock_approvals (business_id, sale_id, approved_by)
  VALUES (s.business_id, s.id, approver)
  ON CONFLICT (sale_id) DO UPDATE
    SET business_id = EXCLUDED.business_id,
        approved_by = EXCLUDED.approved_by,
        approved_at = now();

  RETURN jsonb_build_object(
    'approved', true,
    'approved_by', approver,
    'approved_employee_id', approver_employee_id
  );
END;
$$;

-- Allow discount limit bypass only when verified inside a SECURITY DEFINER POS checkout
-- with an Owner/Manager PIN (preserving fail-closed enforcement for direct writes).
CREATE OR REPLACE FUNCTION public.enforce_discount_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  limit_pct numeric;
  gross numeric;
  pct numeric;
  r app_role;
  v_pin_approved text;
BEGIN
  SELECT COALESCE(discount_limit_percent, 0) INTO limit_pct
    FROM public.business_settings WHERE business_id = NEW.business_id;
  IF COALESCE(limit_pct, 0) <= 0 THEN RETURN NEW; END IF;

  gross := COALESCE(NEW.subtotal, 0) + COALESCE(NEW.discount, 0);
  IF gross <= 0 THEN RETURN NEW; END IF;
  pct := (COALESCE(NEW.discount, 0) / gross) * 100;
  IF pct <= limit_pct + 0.0001 THEN RETURN NEW; END IF;

  v_pin_approved := NULLIF(current_setting('app.discount_pin_approved_by', true), '');
  IF v_pin_approved IS NOT NULL THEN
    RETURN NEW;
  END IF;

  r := public.business_role(NEW.business_id);
  IF r IS NULL OR r NOT IN ('owner','admin','manager') THEN
    RAISE EXCEPTION 'Discounts above %%% need manager approval (this one is %%%)',
      ROUND(limit_pct, 2), ROUND(pct, 2);
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.enforce_discount_limit() FROM PUBLIC, anon, authenticated;

-- Update create_complete_pos_sale to recognize Owner/Manager staff PINs for discount
-- overrides as well as negative-stock approval while keeping serial allocation intact.
CREATE OR REPLACE FUNCTION public.create_complete_pos_sale(
  _sale jsonb,
  _items jsonb,
  _payments jsonb,
  _pin text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions'
AS $$
DECLARE
  v_business_id uuid;
  v_sale_id uuid;
  v_location_id uuid;
  sale_row public.sales%ROWTYPE;
  item jsonb;
  addon jsonb;
  payment jsonb;
  sale_item_id uuid;
  approval_result jsonb;
  final_paid numeric;
  final_refunds numeric;
  item_net numeric;
  item_discount numeric;
  item_tax numeric;
  order_discount numeric;
  v_subtotal numeric;
  v_discount numeric;
  v_tax numeric;
  v_total numeric;
  v_exchange_rate numeric;
  v_line_tax_type text;
  v_line_tax_rate numeric;
  v_is_ph_non_vat boolean := false;
  v_product_id uuid;
  v_track_serial boolean;
  v_explicit_serial_ids uuid[];
  v_auto_serial_ids uuid[];
  v_final_serial_ids uuid[];
  v_needed_serials integer;
  line_result record;
  v_discount_approver text;
  v_needs_neg_stock boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in before completing a POS sale';
  END IF;
  IF jsonb_typeof(_sale) IS DISTINCT FROM 'object'
     OR jsonb_typeof(_items) IS DISTINCT FROM 'array'
     OR (_payments IS NOT NULL AND jsonb_typeof(_payments) IS DISTINCT FROM 'array') THEN
    RAISE EXCEPTION 'Invalid POS sale payload';
  END IF;
  IF jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION 'A POS sale must contain at least one item';
  END IF;

  v_business_id := NULLIF(_sale->>'business_id', '')::uuid;
  v_sale_id := NULLIF(_sale->>'id', '')::uuid;
  v_location_id := NULLIF(_sale->>'location_id', '')::uuid;
  IF v_business_id IS NULL OR v_sale_id IS NULL
     OR NOT public.can_write_business(v_business_id) THEN
    RAISE EXCEPTION 'Not allowed to complete a sale for this business';
  END IF;
  IF NULLIF(_sale->>'customer_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.customers c
     WHERE c.id = (_sale->>'customer_id')::uuid AND c.business_id = v_business_id
  ) THEN
    RAISE EXCEPTION 'Customer does not belong to this business';
  END IF;
  IF v_location_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.warehouses w
     WHERE w.id = v_location_id AND w.business_id = v_business_id
  ) THEN
    RAISE EXCEPTION 'Location does not belong to this business';
  END IF;
  IF NULLIF(_sale->>'register_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.cash_registers r
     WHERE r.id = (_sale->>'register_id')::uuid AND r.business_id = v_business_id AND r.status = 'open'
  ) THEN
    RAISE EXCEPTION 'Cash register is not open for this business';
  END IF;

  SELECT * INTO sale_row FROM public.sales WHERE id = v_sale_id FOR UPDATE;
  IF FOUND THEN
    IF sale_row.business_id <> v_business_id THEN
      RAISE EXCEPTION 'POS sale request is not available';
    END IF;
    IF sale_row.inventory_posted AND sale_row.status = 'completed' THEN
      RETURN to_jsonb(sale_row);
    END IF;
    RAISE EXCEPTION 'An incomplete sale already exists for this request';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(_items) AS line(value)
     WHERE NULLIF(line.value->>'product_id', '') IS NULL
        OR COALESCE(NULLIF(line.value->>'quantity', '')::numeric, 0) <= 0
        OR COALESCE(NULLIF(line.value->>'unit_price', '')::numeric, 0) < 0
  ) THEN
    RAISE EXCEPTION 'Each POS line must have a product, positive quantity, and non-negative price';
  END IF;

  -- If a manager PIN was provided, validate it for discount override context before inserting sales row
  IF NULLIF(_pin, '') IS NOT NULL THEN
    SELECT COALESCE(e.user_id, e.id)::text
      INTO v_discount_approver
      FROM public.staff_pin_credentials sc
      JOIN public.employees e
        ON e.id = sc.employee_id
       AND e.business_id = sc.business_id
     WHERE sc.business_id = v_business_id
       AND e.status = 'active'
       AND sc.pin_hash = extensions.crypt(COALESCE(_pin, ''), sc.pin_hash)
       AND (
         lower(COALESCE(e.position, '')) LIKE '%owner%'
         OR lower(COALESCE(e.position, '')) LIKE '%manager%'
         OR lower(COALESCE(e.position, '')) LIKE '%admin%'
         OR EXISTS (
           SELECT 1
             FROM public.user_businesses ub
            WHERE ub.business_id = v_business_id
              AND ub.user_id = e.user_id
              AND ub.status = 'active'
              AND ub.role::text IN ('owner', 'admin', 'manager')
         )
       )
     LIMIT 1;

    IF v_discount_approver IS NULL THEN
      SELECT c.user_id::text
        INTO v_discount_approver
        FROM public.negative_stock_pin_credentials c
        JOIN public.user_businesses ub
          ON ub.business_id = c.business_id
         AND ub.user_id = c.user_id
         AND ub.status = 'active'
       WHERE c.business_id = v_business_id
         AND ub.role::text IN ('owner', 'admin', 'manager')
         AND c.pin_hash = extensions.crypt(COALESCE(_pin, ''), c.pin_hash)
       LIMIT 1;
    END IF;

    IF v_discount_approver IS NOT NULL THEN
      PERFORM set_config('app.discount_pin_approved_by', v_discount_approver, true);
    END IF;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.business_compliance bc
     WHERE bc.business_id = v_business_id
       AND bc.jurisdiction = 'PH'
       AND bc.vat_registration_type <> 'vat'
  ) INTO v_is_ph_non_vat;

  SELECT
    ROUND(COALESCE(SUM(t.net), 0), 2),
    ROUND(COALESCE(SUM(t.discount), 0), 2),
    ROUND(COALESCE(SUM(t.tax), 0), 2)
  INTO item_net, item_discount, item_tax
  FROM jsonb_array_elements(_items) AS line(value)
  CROSS JOIN LATERAL public.sale_line_totals(
    NULLIF(line.value->>'quantity', '')::numeric,
    NULLIF(line.value->>'unit_price', '')::numeric,
    COALESCE(NULLIF(line.value->>'discount', '')::numeric, 0),
    COALESCE(NULLIF(line.value->>'discount_type', ''), 'amount'),
    CASE
      WHEN COALESCE(
        NULLIF(line.value->>'tax_type', ''),
        (SELECT p.default_tax_type FROM public.products p WHERE p.id = NULLIF(line.value->>'product_id', '')::uuid AND p.business_id = v_business_id),
        'VAT'
      ) IN ('VAT_EXEMPT', 'ZERO_RATED') OR v_is_ph_non_vat
      THEN 0
      ELSE COALESCE(NULLIF(line.value->>'tax_rate', '')::numeric, 0)
    END,
    COALESCE(NULLIF(_sale->>'tax_inclusive', '')::boolean, false)
  ) AS t;

  v_subtotal := ROUND(item_net, 2);
  order_discount := CASE
    WHEN COALESCE(NULLIF(_sale->>'discount_type', ''), 'amount') = 'percent'
      THEN ROUND(v_subtotal * LEAST(GREATEST(COALESCE(NULLIF(_sale->>'discount_value', '')::numeric, 0), 0), 100) / 100, 2)
    ELSE ROUND(LEAST(GREATEST(COALESCE(NULLIF(_sale->>'discount_value', '')::numeric, 0), 0), v_subtotal), 2)
  END;
  v_discount := ROUND(item_discount + order_discount, 2);
  v_tax := ROUND(
    item_tax * CASE WHEN v_subtotal > 0 THEN (v_subtotal - order_discount) / v_subtotal ELSE 1 END,
    2
  );
  v_total := GREATEST(ROUND(
    v_subtotal - order_discount + v_tax
      + ROUND(COALESCE(NULLIF(_sale->>'shipping', '')::numeric, 0), 2)
      + ROUND(COALESCE(NULLIF(_sale->>'other_charges', '')::numeric, 0), 2),
    2
  ), 0);
  v_exchange_rate := COALESCE(NULLIF(_sale->>'exchange_rate', '')::numeric, 1);

  INSERT INTO public.sales (
    id, business_id, document_type, sale_number, sale_type, channel, source,
    customer_id, location_id, register_id, currency, exchange_rate,
    tax_inclusive, status, payment_status, payment_method, sale_date,
    salesperson_id, created_by, subtotal, discount, discount_type,
    discount_value, tax, shipping, other_charges, total, paid, cost_total,
    base_total, statutory_discount_type, statutory_buyer_name,
    statutory_buyer_id, statutory_buyer_tin, statutory_discount_amount,
    statutory_eligibility_confirmed, notes
  ) VALUES (
    v_sale_id, v_business_id, 'pos_sale', NULL, 'pos_sale', 'pos',
    COALESCE(NULLIF(_sale->>'source', ''), 'pos'),
    NULLIF(_sale->>'customer_id', '')::uuid,
    v_location_id,
    NULLIF(_sale->>'register_id', '')::uuid,
    NULLIF(_sale->>'currency', ''), v_exchange_rate,
    COALESCE(NULLIF(_sale->>'tax_inclusive', '')::boolean, false),
    'draft', 'unpaid',
    COALESCE(NULLIF(_sale->>'payment_method', ''), 'cash'),
    COALESCE(NULLIF(_sale->>'sale_date', '')::date, CURRENT_DATE),
    auth.uid(), auth.uid(),
    v_subtotal, v_discount,
    COALESCE(NULLIF(_sale->>'discount_type', ''), 'amount'),
    COALESCE(NULLIF(_sale->>'discount_value', '')::numeric, 0),
    v_tax,
    ROUND(COALESCE(NULLIF(_sale->>'shipping', '')::numeric, 0), 2),
    ROUND(COALESCE(NULLIF(_sale->>'other_charges', '')::numeric, 0), 2),
    v_total, 0, 0, ROUND(v_total * v_exchange_rate, 2),
    NULLIF(_sale->>'statutory_discount_type', ''),
    NULLIF(_sale->>'statutory_buyer_name', ''),
    NULLIF(_sale->>'statutory_buyer_id', ''),
    NULLIF(_sale->>'statutory_buyer_tin', ''),
    COALESCE(NULLIF(_sale->>'statutory_discount_amount', '')::numeric, 0),
    COALESCE(NULLIF(_sale->>'statutory_eligibility_confirmed', '')::boolean, false),
    NULLIF(_sale->>'notes', '')
  );

  FOR item IN SELECT value FROM jsonb_array_elements(_items) AS lines(value) LOOP
    v_product_id := NULLIF(item->>'product_id', '')::uuid;
    SELECT p.track_serial INTO v_track_serial
      FROM public.products p
     WHERE p.id = v_product_id AND p.business_id = v_business_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A POS item does not belong to this business';
    END IF;
    IF NULLIF(item->>'variant_id', '') IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.product_variants v
       WHERE v.id = (item->>'variant_id')::uuid AND v.product_id = v_product_id
    ) THEN
      RAISE EXCEPTION 'A POS variant does not belong to its product';
    END IF;

    v_line_tax_type := COALESCE(
      NULLIF(item->>'tax_type', ''),
      (SELECT p.default_tax_type FROM public.products p WHERE p.id = v_product_id AND p.business_id = v_business_id),
      'VAT'
    );
    v_line_tax_rate := CASE
      WHEN v_line_tax_type IN ('VAT_EXEMPT', 'ZERO_RATED') OR v_is_ph_non_vat THEN 0
      ELSE COALESCE(NULLIF(item->>'tax_rate', '')::numeric, 0)
    END;

    v_explicit_serial_ids := CASE
      WHEN jsonb_typeof(item->'serial_ids') = 'array'
        THEN ARRAY(
          SELECT DISTINCT s.id
            FROM public.serial_numbers s
           WHERE s.business_id = v_business_id
             AND s.product_id = v_product_id
             AND s.id = ANY(ARRAY(SELECT value::uuid FROM jsonb_array_elements_text(item->'serial_ids')))
        )
      ELSE ARRAY[]::uuid[]
    END;

    v_needed_serials := GREATEST(ROUND((item->>'quantity')::numeric)::integer - COALESCE(array_length(v_explicit_serial_ids, 1), 0), 0);
    IF COALESCE(v_track_serial, false) AND v_needed_serials > 0 THEN
      SELECT ARRAY(
        SELECT s.id
          FROM public.serial_numbers s
         WHERE s.business_id = v_business_id
           AND s.product_id = v_product_id
           AND s.status = 'in_stock'
           AND NOT (s.id = ANY(v_explicit_serial_ids))
         ORDER BY
           CASE
             WHEN v_location_id IS NOT NULL AND s.warehouse_id = v_location_id THEN 0
             WHEN s.warehouse_id IS NULL THEN 1
             ELSE 2
           END,
           s.created_at ASC,
           s.id ASC
         LIMIT v_needed_serials
         FOR UPDATE SKIP LOCKED
      ) INTO v_auto_serial_ids;
      v_final_serial_ids := v_explicit_serial_ids || COALESCE(v_auto_serial_ids, ARRAY[]::uuid[]);
    ELSE
      v_final_serial_ids := v_explicit_serial_ids;
    END IF;

    IF COALESCE(array_length(v_final_serial_ids, 1), 0) > 0 THEN
      UPDATE public.serial_numbers
         SET status = 'sold',
             updated_at = now()
       WHERE business_id = v_business_id
         AND product_id = v_product_id
         AND id = ANY(v_final_serial_ids)
         AND status <> 'sold';
    END IF;

    sale_item_id := gen_random_uuid();
    SELECT * INTO line_result
      FROM public.sale_line_totals(
        NULLIF(item->>'quantity', '')::numeric,
        NULLIF(item->>'unit_price', '')::numeric,
        COALESCE(NULLIF(item->>'discount', '')::numeric, 0),
        COALESCE(NULLIF(item->>'discount_type', ''), 'amount'),
        v_line_tax_rate,
        COALESCE(NULLIF(_sale->>'tax_inclusive', '')::boolean, false)
      );

    INSERT INTO public.sale_items (
      id, business_id, sale_id, product_id, variant_id, product_name, sku,
      unit, serial_ids, quantity, unit_price, unit_cost, discount, discount_type,
      tax_rate, tax_type, tax, total, condition, notes
    ) VALUES (
      sale_item_id, v_business_id, v_sale_id,
      v_product_id,
      NULLIF(item->>'variant_id', '')::uuid,
      NULLIF(item->>'product_name', ''), NULLIF(item->>'sku', ''),
      NULLIF(item->>'unit', ''),
      NULLIF(v_final_serial_ids, ARRAY[]::uuid[]),
      (item->>'quantity')::numeric,
      (item->>'unit_price')::numeric, COALESCE(NULLIF(item->>'unit_cost', '')::numeric, 0),
      line_result.discount, COALESCE(NULLIF(item->>'discount_type', ''), 'amount'),
      v_line_tax_rate, v_line_tax_type, line_result.tax, line_result.total,
      NULLIF(item->>'condition', ''), NULLIF(item->>'notes', '')
    );

    FOR addon IN SELECT value FROM jsonb_array_elements(COALESCE(item->'addons', '[]'::jsonb)) AS addons(value) LOOP
      IF NULLIF(addon->>'option_id', '') IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.addon_options o
         WHERE o.id = (addon->>'option_id')::uuid AND o.business_id = v_business_id
      ) THEN
        RAISE EXCEPTION 'A POS add-on does not belong to this business';
      END IF;
      INSERT INTO public.sale_item_addons (
        business_id, sale_item_id, option_id, group_name, option_name, extra_price, extra_cost
      ) VALUES (
        v_business_id, sale_item_id, NULLIF(addon->>'option_id', '')::uuid,
        addon->>'group_name', addon->>'option_name',
        COALESCE(NULLIF(addon->>'extra_price', '')::numeric, 0),
        COALESCE(NULLIF(addon->>'extra_cost', '')::numeric, 0)
      );
    END LOOP;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_payments, '[]'::jsonb)) AS p(value)
     WHERE COALESCE(NULLIF(p.value->>'amount', '')::numeric, 0) <= 0
        OR COALESCE(NULLIF(p.value->>'tendered', '')::numeric, 0) < 0
  ) THEN
    RAISE EXCEPTION 'Payment amounts must be positive and tendered amounts cannot be negative';
  END IF;
  IF (
    SELECT COALESCE(SUM(NULLIF(p.value->>'amount', '')::numeric), 0)
      FROM jsonb_array_elements(COALESCE(_payments, '[]'::jsonb)) AS p(value)
  ) > v_total + 0.009 THEN
    RAISE EXCEPTION 'Payments exceed the sale total';
  END IF;

  PERFORM public.validate_sale_tax_for_items(
    v_sale_id, v_business_id, v_subtotal,
    COALESCE(NULLIF(_sale->>'discount_type', ''), 'amount'),
    COALESCE(NULLIF(_sale->>'discount_value', '')::numeric, 0),
    v_tax, COALESCE(NULLIF(_sale->>'tax_inclusive', '')::boolean, false)
  );

  FOR payment IN SELECT value FROM jsonb_array_elements(COALESCE(_payments, '[]'::jsonb)) AS p(value) LOOP
    INSERT INTO public.sale_payments (
      business_id, sale_id, register_id, method, amount, tendered,
      change_given, is_refund, reference, notes, created_by
    ) VALUES (
      v_business_id, v_sale_id, NULLIF(_sale->>'register_id', '')::uuid,
      COALESCE(NULLIF(payment->>'method', ''), 'cash'),
      (payment->>'amount')::numeric, NULLIF(payment->>'tendered', '')::numeric,
      CASE WHEN NULLIF(payment->>'tendered', '') IS NOT NULL
        THEN GREATEST(ROUND(
          (payment->>'tendered')::numeric - (payment->>'amount')::numeric, 2
        ), 0)
        ELSE 0
      END,
      false, NULLIF(payment->>'reference', ''), NULLIF(payment->>'notes', ''), auth.uid()
    );
  END LOOP;

  IF NULLIF(_pin, '') IS NOT NULL THEN
    approval_result := public.approve_negative_stock_sale(v_sale_id, _pin);
    -- Only raise if negative-stock approval was actually enabled & failed on an invalid PIN;
    -- if negative-stock approval isn't enabled (e.g. _pin was used for a discount override), allow.
    SELECT COALESCE(bs.negative_stock_requires_approval, false)
      INTO v_needs_neg_stock
      FROM public.business_settings bs
     WHERE bs.business_id = v_business_id;
    IF v_needs_neg_stock
       AND NOT COALESCE((approval_result->>'approved')::boolean, false)
       AND COALESCE(approval_result->>'message', '') NOT ILIKE '%not enabled%' THEN
      RAISE EXCEPTION '%',
        COALESCE(approval_result->>'message', 'Manager approval was not granted');
    END IF;
  END IF;

  PERFORM public.complete_sale(v_sale_id);

  SELECT COALESCE(SUM(CASE WHEN is_refund THEN -amount ELSE amount END), 0),
         COALESCE(SUM(CASE WHEN is_refund THEN amount ELSE 0 END), 0)
    INTO final_paid, final_refunds
    FROM public.sale_payments
   WHERE sale_id = v_sale_id;
  UPDATE public.sales
     SET paid = final_paid,
         payment_status = CASE
           WHEN final_refunds > 0 AND final_paid <= 0.009 THEN 'refunded'
           WHEN final_refunds > 0 THEN 'partially_refunded'
           WHEN final_paid <= 0.009 THEN 'unpaid'
           WHEN final_paid + 0.009 >= total THEN 'paid'
           ELSE 'partially_paid'
         END,
         updated_at = now()
   WHERE id = v_sale_id;

  SELECT * INTO sale_row FROM public.sales WHERE id = v_sale_id;
  RETURN to_jsonb(sale_row);
END;
$$;

REVOKE ALL ON FUNCTION public.create_complete_pos_sale(jsonb, jsonb, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_complete_pos_sale(jsonb, jsonb, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
