-- Ordered copy of drizzle/migrations/0058_selected_security_hardening.sql
-- Part of reconstructed Daraven migration suite for pjbnnblwmwnijfhgqyeq

-- Security hardening for the explicitly selected scan findings.

-- POS QR intents are created and updated only by the server; a sale may use a
-- verified intent once, and only for the exact saved sale total.
CREATE TABLE IF NOT EXISTS public.pos_qrph_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  payment_intent_id text NOT NULL UNIQUE,
  paymongo_payment_id text UNIQUE,
  sale_id uuid UNIQUE REFERENCES public.sales(id) ON DELETE RESTRICT,
  mode text NOT NULL CHECK (mode IN ('test', 'live')),
  amount_centavos integer NOT NULL CHECK (amount_centavos >= 100),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'expired')),
  expires_at timestamptz NOT NULL,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.pos_qrph_payments TO authenticated;
GRANT ALL ON public.pos_qrph_payments TO service_role;
ALTER TABLE public.pos_qrph_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "payment roles read own POS QR intents" ON public.pos_qrph_payments
  FOR SELECT TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant', 'cashier'));
CREATE INDEX pos_qrph_payments_business_status_idx
  ON public.pos_qrph_payments (business_id, status, expires_at DESC);

-- Count one public referral visit per partner, network address, and day.
ALTER TABLE public.affiliate_clicks
  ADD COLUMN IF NOT EXISTS visitor_hash text,
  ADD COLUMN IF NOT EXISTS click_day date;
UPDATE public.affiliate_clicks
   SET click_day = (created_at AT TIME ZONE 'UTC')::date
 WHERE click_day IS NULL;
ALTER TABLE public.affiliate_clicks
  ALTER COLUMN click_day SET DEFAULT ((now() AT TIME ZONE 'UTC')::date),
  ALTER COLUMN click_day SET NOT NULL;
CREATE UNIQUE INDEX affiliate_clicks_daily_visitor_uniq
  ON public.affiliate_clicks (partner_id, click_day, visitor_hash)
  WHERE visitor_hash IS NOT NULL;
REVOKE SELECT ON public.affiliate_clicks FROM authenticated;
GRANT SELECT (id, partner_id) ON public.affiliate_clicks TO authenticated;

-- Enforce max_users across both active memberships and unexpired invitations.
CREATE INDEX IF NOT EXISTS user_businesses_business_status_idx
  ON public.user_businesses (business_id, status);
CREATE INDEX IF NOT EXISTS team_invitations_business_expiry_idx
  ON public.team_invitations (business_id, expires_at)
  WHERE status = 'pending';

CREATE OR REPLACE FUNCTION public.enforce_team_seat_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_business_id uuid;
  v_user_id uuid;
  v_user_email text;
  v_plan_id uuid;
  v_plan_slug text;
  v_limit numeric;
  v_enabled boolean;
  v_active_count integer;
  v_pending_count integer;
BEGIN
  IF TG_TABLE_NAME = 'user_businesses' THEN
    v_business_id := NEW.business_id;
    v_user_id := NEW.user_id;
    IF NEW.role::text = 'owner' THEN
      RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' THEN
      IF NEW.status IS DISTINCT FROM 'active' OR OLD.status = 'active' THEN
        RETURN NEW;
      END IF;
    END IF;
    SELECT lower(u.email) INTO v_user_email FROM auth.users u WHERE u.id = v_user_id;
  ELSIF TG_TABLE_NAME = 'team_invitations' THEN
    v_business_id := NEW.business_id;
    IF NEW.status <> 'pending' OR NEW.expires_at <= now() THEN
      RETURN NEW;
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported team seat table';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_business_id::text, 0));

  SELECT s.plan_id, p.slug
    INTO v_plan_id, v_plan_slug
    FROM public.subscriptions s
    JOIN public.subscription_plans p ON p.id = s.plan_id
   WHERE s.business_id = v_business_id
     AND s.status IN ('trialing', 'active', 'past_due')
   ORDER BY s.created_at DESC
   LIMIT 1;

  IF v_plan_id IS NULL THEN
    SELECT p.id, p.slug INTO v_plan_id, v_plan_slug
      FROM public.subscription_plans p
     WHERE p.slug = 'free'
     LIMIT 1;
  END IF;
  IF v_plan_id IS NULL THEN
    RAISE EXCEPTION 'Team seat entitlement could not be verified';
  END IF;

  SELECT e.enabled, e.limit_value INTO v_enabled, v_limit
    FROM public.plan_entitlements e
   WHERE e.plan_id = v_plan_id AND e.feature_key = 'max_users';
  IF NOT FOUND THEN
    IF v_plan_slug LIKE 'all_access_%' OR v_plan_slug = 'business' THEN
      RETURN NEW;
    ELSIF v_plan_slug = 'pro' THEN
      v_enabled := true;
      v_limit := 10;
    ELSE
      v_enabled := true;
      v_limit := 2;
    END IF;
  END IF;
  IF NOT COALESCE(v_enabled, false) THEN
    RAISE EXCEPTION 'This plan does not allow additional team members';
  END IF;
  IF v_limit IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT count(*)::integer INTO v_active_count
    FROM public.user_businesses ub
   WHERE ub.business_id = v_business_id AND ub.status = 'active';
  SELECT count(*)::integer INTO v_pending_count
    FROM public.team_invitations i
   WHERE i.business_id = v_business_id
     AND i.status = 'pending'
     AND i.expires_at > now()
     AND (TG_TABLE_NAME <> 'team_invitations' OR i.id <> NEW.id)
     AND (v_user_email IS NULL OR lower(i.email) <> v_user_email);

  IF v_active_count + v_pending_count >= v_limit THEN
    RAISE EXCEPTION 'Team member limit reached';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.enforce_team_seat_limit() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS enforce_user_business_seat_limit ON public.user_businesses;
CREATE TRIGGER enforce_user_business_seat_limit
  BEFORE INSERT OR UPDATE OF status ON public.user_businesses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_team_seat_limit();
DROP TRIGGER IF EXISTS enforce_team_invitation_seat_limit ON public.team_invitations;
CREATE TRIGGER enforce_team_invitation_seat_limit
  BEFORE INSERT OR UPDATE OF status, expires_at ON public.team_invitations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_team_seat_limit();

-- Add-on prices and recipe cost inputs are editable only by business managers.
DROP POLICY IF EXISTS "addon_groups writers insert" ON public.addon_groups;
DROP POLICY IF EXISTS "addon_groups writers update" ON public.addon_groups;
CREATE POLICY "managers configure addon groups" ON public.addon_groups
  FOR INSERT TO authenticated
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "managers update addon groups" ON public.addon_groups
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));

DROP POLICY IF EXISTS "addon_options writers insert" ON public.addon_options;
DROP POLICY IF EXISTS "addon_options writers update" ON public.addon_options;
DROP POLICY IF EXISTS "addon_options writers delete unused" ON public.addon_options;
CREATE POLICY "managers configure addon options" ON public.addon_options
  FOR INSERT TO authenticated
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "managers update addon options" ON public.addon_options
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "managers delete unused addon options" ON public.addon_options
  FOR DELETE TO authenticated
  USING (
    public.business_role(business_id)::text IN ('owner', 'admin', 'manager')
    AND NOT EXISTS (SELECT 1 FROM public.sale_item_addons s WHERE s.option_id = addon_options.id)
  );

DROP POLICY IF EXISTS "addon_option_components writers insert" ON public.addon_option_components;
DROP POLICY IF EXISTS "addon_option_components writers update" ON public.addon_option_components;
DROP POLICY IF EXISTS "addon_option_components writers delete" ON public.addon_option_components;
CREATE POLICY "managers configure addon ingredients" ON public.addon_option_components
  FOR INSERT TO authenticated
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "managers update addon ingredients" ON public.addon_option_components
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "managers delete addon ingredients" ON public.addon_option_components
  FOR DELETE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));

DROP POLICY IF EXISTS "product_addon_groups writers insert" ON public.product_addon_groups;
DROP POLICY IF EXISTS "product_addon_groups writers update" ON public.product_addon_groups;
DROP POLICY IF EXISTS "product_addon_groups writers delete" ON public.product_addon_groups;
CREATE POLICY "managers link addon groups" ON public.product_addon_groups
  FOR INSERT TO authenticated
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "managers update addon links" ON public.product_addon_groups
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "managers delete addon links" ON public.product_addon_groups
  FOR DELETE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));

DROP POLICY IF EXISTS "members insert" ON public.bill_of_materials;
DROP POLICY IF EXISTS "members update" ON public.bill_of_materials;
DROP POLICY IF EXISTS "members delete" ON public.bill_of_materials;
DROP POLICY IF EXISTS "members insert" ON public.bom_items;
DROP POLICY IF EXISTS "members update" ON public.bom_items;
DROP POLICY IF EXISTS "members delete" ON public.bom_items;
CREATE POLICY "recipe managers insert" ON public.bill_of_materials
  FOR INSERT TO authenticated
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "recipe managers update" ON public.bill_of_materials
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "recipe managers delete" ON public.bill_of_materials
  FOR DELETE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "recipe managers insert components" ON public.bom_items
  FOR INSERT TO authenticated
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "recipe managers update components" ON public.bom_items
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "recipe managers delete components" ON public.bom_items
  FOR DELETE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));

CREATE OR REPLACE FUNCTION public.produce_from_bom(_bom_id uuid, _batches numeric DEFAULT 1)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  b public.bill_of_materials%ROWTYPE; it record; need numeric; avail numeric; out_qty numeric;
  cost_total numeric := 0; n integer := 0; wh uuid;
BEGIN
  IF COALESCE(_batches, 0) <= 0 THEN RAISE EXCEPTION 'Batches must be greater than zero'; END IF;
  SELECT * INTO b FROM public.bill_of_materials WHERE id = _bom_id;
  IF b.id IS NULL THEN RAISE EXCEPTION 'Recipe not found'; END IF;
  IF COALESCE(public.business_role(b.business_id)::text, '') NOT IN ('owner', 'admin', 'manager', 'inventory_staff', 'warehouse_staff') THEN
    RAISE EXCEPTION 'Only authorized inventory roles can run this recipe';
  END IF;
  IF b.variant_id IS NULL AND EXISTS (SELECT 1 FROM public.products WHERE id = b.product_id AND has_variants) THEN
    RAISE EXCEPTION 'This product has variants — produce from a variant recipe';
  END IF;
  SELECT COALESCE(p.default_location_id, (SELECT w.id FROM public.warehouses w WHERE w.business_id = b.business_id AND COALESCE(w.is_active, true) ORDER BY w.is_default DESC, w.created_at LIMIT 1))
    INTO wh FROM public.products p WHERE p.id = b.product_id;
  out_qty := COALESCE(b.output_quantity, 1) * _batches;
  IF out_qty <= 0 THEN RAISE EXCEPTION 'Output quantity must be greater than zero'; END IF;
  FOR it IN
    SELECT bi.component_product_id AS pid, bi.quantity AS qty, p.name,
           COALESCE((SELECT SUM(ib.quantity) FROM public.inventory_balances ib WHERE ib.product_id = bi.component_product_id), COALESCE(p.stock, 0)) AS on_hand
      FROM public.bom_items bi JOIN public.products p ON p.id = bi.component_product_id WHERE bi.bom_id = b.id
  LOOP
    n := n + 1; need := it.qty * _batches; avail := COALESCE(it.on_hand, 0);
    IF avail < need THEN RAISE EXCEPTION 'Not enough stock of %: % available, % needed', it.name, avail, need; END IF;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'This recipe has no components'; END IF;
  FOR it IN
    SELECT bi.component_product_id AS pid, bi.quantity AS qty, COALESCE(NULLIF(p.average_cost, 0), p.cost_price, 0) AS cost
      FROM public.bom_items bi JOIN public.products p ON p.id = bi.component_product_id WHERE bi.bom_id = b.id
  LOOP
    need := it.qty * _batches;
    INSERT INTO public.inventory_movements (business_id, product_id, warehouse_id, type, quantity, base_quantity, unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, notes, created_by)
    VALUES (b.business_id, it.pid, wh, 'consumption', need, need, it.cost, it.cost * need, b.name, 'production', b.id, CURRENT_DATE, 'Production - consumed', 'Consumed by production run', auth.uid());
    cost_total := cost_total + (it.cost * need);
  END LOOP;
  INSERT INTO public.inventory_movements (business_id, product_id, variant_id, warehouse_id, type, quantity, base_quantity, unit_cost, total_cost, reference, reference_type, reference_id, movement_date, reason, notes, created_by)
  VALUES (b.business_id, b.product_id, b.variant_id, wh, 'production', out_qty, out_qty, ROUND(cost_total / out_qty, 4), cost_total, b.name, 'production', b.id, CURRENT_DATE, 'Production', 'Produced from bill of materials', auth.uid());
  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (b.business_id, auth.uid(), 'production_run', 'inventory', b.name, jsonb_build_object('batches', _batches, 'output', out_qty, 'cost', cost_total, 'variant_id', b.variant_id));
  RETURN out_qty;
END; $function$
;
REVOKE ALL ON FUNCTION public.produce_from_bom(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.produce_from_bom(uuid, numeric) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.recalc_product_cost_from_bom(_product_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b record; total numeric; out_qty numeric; bid uuid;
BEGIN
  SELECT business_id INTO bid FROM public.products WHERE id = _product_id;
  IF bid IS NULL THEN RETURN; END IF;
  IF auth.uid() IS NOT NULL AND pg_trigger_depth() = 0
     AND COALESCE(public.business_role(bid)::text, '') NOT IN ('owner', 'admin', 'manager') THEN
    RAISE EXCEPTION 'Only owners, admins, and managers can recalculate recipe costs';
  END IF;
  FOR b IN SELECT * FROM public.bill_of_materials WHERE product_id = _product_id ORDER BY created_at LOOP
    out_qty := GREATEST(COALESCE(b.output_quantity, 1), 0.000001);
    SELECT COALESCE(SUM(bi.quantity * COALESCE(NULLIF(p.cost_price, 0), p.average_cost, 0)), 0) INTO total
      FROM public.bom_items bi JOIN public.products p ON p.id = bi.component_product_id WHERE bi.bom_id = b.id;
    IF b.variant_id IS NULL THEN
      UPDATE public.products SET cost_price = ROUND(total / out_qty, 4), has_bom = true, updated_at = now()
       WHERE id = _product_id AND cost_price IS DISTINCT FROM ROUND(total / out_qty, 4);
    ELSE
      UPDATE public.product_variants SET cost_price = ROUND(total / out_qty, 4)
       WHERE id = b.variant_id AND cost_price IS DISTINCT FROM ROUND(total / out_qty, 4);
      UPDATE public.products SET has_bom = true WHERE id = _product_id AND NOT COALESCE(has_bom, false);
    END IF;
  END LOOP;
END; $function$
;
REVOKE ALL ON FUNCTION public.recalc_product_cost_from_bom(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recalc_product_cost_from_bom(uuid) TO authenticated, service_role;

-- Make the default POS discount ceiling 20%; only owner/admin/manager may exceed it.
CREATE OR REPLACE FUNCTION public.enforce_discount_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  limit_pct numeric := 20;
  gross numeric;
  pct numeric;
  actor_role text;
BEGIN
  SELECT COALESCE(NULLIF(discount_limit_percent, 0), 20)
    INTO limit_pct
    FROM public.business_settings
   WHERE business_id = NEW.business_id;
  IF NOT FOUND THEN limit_pct := 20; END IF;
  gross := COALESCE(NEW.subtotal, 0) + COALESCE(NEW.discount, 0);
  IF gross <= 0 THEN RETURN NEW; END IF;
  pct := (COALESCE(NEW.discount, 0) / gross) * 100;
  IF pct <= limit_pct + 0.0001 THEN RETURN NEW; END IF;
  actor_role := public.business_role(NEW.business_id)::text;
  IF actor_role IS NULL OR actor_role NOT IN ('owner', 'admin', 'manager') THEN
    RAISE EXCEPTION 'Discounts above %%% require an owner, admin, or manager', ROUND(limit_pct, 2);
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS enforce_discount_limit_trg ON public.sales;
CREATE TRIGGER enforce_discount_limit_trg
  BEFORE INSERT OR UPDATE OF discount, subtotal ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.enforce_discount_limit();
REVOKE ALL ON FUNCTION public.enforce_discount_limit() FROM PUBLIC, anon, authenticated;

-- Former members lose personal employee and payroll reads with their membership.
DROP POLICY IF EXISTS "sensitive read" ON public.employees;
CREATE POLICY "active members read sensitive employee rows" ON public.employees
  FOR SELECT TO authenticated
  USING (
    public.is_business_member(business_id)
    AND (
      public.can_manage_sensitive(business_id)
      OR user_id = (select auth.uid())
    )
  );
DROP POLICY IF EXISTS "sensitive read" ON public.payroll;
CREATE POLICY "active members read sensitive payroll rows" ON public.payroll
  FOR SELECT TO authenticated
  USING (
    public.is_business_member(business_id)
    AND (
      public.can_manage_sensitive(business_id)
      OR EXISTS (
        SELECT 1 FROM public.employees e
         WHERE e.id = payroll.employee_id
           AND e.business_id = payroll.business_id
           AND e.user_id = (select auth.uid())
      )
    )
  );

-- Restrict direct stock-batch edits and supplier-credit posting to inventory or finance roles.
DROP POLICY IF EXISTS "writers insert batches" ON public.batches;
DROP POLICY IF EXISTS "writers update batches" ON public.batches;
DROP POLICY IF EXISTS "writers delete batches" ON public.batches;

DROP POLICY IF EXISTS "purchase_returns_insert" ON public.purchase_returns;
DROP POLICY IF EXISTS "purchase_returns_update" ON public.purchase_returns;
DROP POLICY IF EXISTS "purchase_returns_delete" ON public.purchase_returns;
DROP POLICY IF EXISTS "purchase_return_items_insert" ON public.purchase_return_items;
DROP POLICY IF EXISTS "purchase_return_items_update" ON public.purchase_return_items;
DROP POLICY IF EXISTS "purchase_return_items_delete" ON public.purchase_return_items;
DROP POLICY IF EXISTS "supplier_credits_insert" ON public.supplier_credits;
DROP POLICY IF EXISTS "supplier_credits_update" ON public.supplier_credits;
DROP POLICY IF EXISTS "supplier_credits_delete" ON public.supplier_credits;
CREATE POLICY "finance roles create purchase returns" ON public.purchase_returns
  FOR INSERT TO authenticated
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'));
CREATE POLICY "finance roles update purchase returns" ON public.purchase_returns
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'));
CREATE POLICY "managers delete purchase returns" ON public.purchase_returns
  FOR DELETE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "finance roles create purchase return lines" ON public.purchase_return_items
  FOR INSERT TO authenticated
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'));
CREATE POLICY "finance roles update purchase return lines" ON public.purchase_return_items
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'));
CREATE POLICY "managers delete purchase return lines" ON public.purchase_return_items
  FOR DELETE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));
CREATE POLICY "finance roles create supplier credits" ON public.supplier_credits
  FOR INSERT TO authenticated
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'));
CREATE POLICY "finance roles update supplier credits" ON public.supplier_credits
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'));
CREATE POLICY "managers delete supplier credits" ON public.supplier_credits
  FOR DELETE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));

CREATE OR REPLACE FUNCTION public.post_purchase_return(_return_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  pr public.purchase_returns%ROWTYPE;
  it record;
  amount numeric := 0;
  bnum text;
BEGIN
  SELECT * INTO pr FROM public.purchase_returns WHERE id = _return_id FOR UPDATE;
  IF pr.id IS NULL THEN RAISE EXCEPTION 'Return not found'; END IF;
  IF COALESCE(public.business_role(pr.business_id)::text, '') NOT IN ('owner', 'admin', 'manager', 'accountant') THEN
    RAISE EXCEPTION 'Only finance-authorized roles may post supplier returns';
  END IF;
  IF pr.status <> 'draft' THEN RAISE EXCEPTION 'This return was already posted'; END IF;
  PERFORM public.require_capability(pr.business_id, 'enable_returns', 'Supplier returns');
  PERFORM public.require_capability(pr.business_id, 'enable_purchasing', 'Purchasing');

  FOR it IN SELECT * FROM public.purchase_return_items WHERE return_id = _return_id LOOP
    IF it.quantity > 0 THEN
      PERFORM public.validate_return_identity(pr.business_id, it.product_id, it.variant_id,
        pr.warehouse_id, it.batch_id, it.serial_ids, it.quantity, 'Return line');
      bnum := NULL;
      IF it.batch_id IS NOT NULL THEN
        SELECT batch_number INTO bnum FROM public.batches WHERE id = it.batch_id;
        UPDATE public.batches
           SET remaining_quantity = COALESCE(remaining_quantity, 0) - it.quantity, updated_at = now()
         WHERE id = it.batch_id AND business_id = pr.business_id;
        IF (SELECT remaining_quantity FROM public.batches WHERE id = it.batch_id) < -0.0001 THEN
          RAISE EXCEPTION 'Batch % does not have % left to return', bnum, it.quantity;
        END IF;
      END IF;
      IF it.serial_ids IS NOT NULL THEN
        UPDATE public.serial_numbers
           SET status = 'returned', warehouse_id = NULL, updated_at = now()
         WHERE id = ANY(it.serial_ids) AND business_id = pr.business_id;
      END IF;
      INSERT INTO public.inventory_movements
        (business_id, product_id, variant_id, warehouse_id, batch_id, batch_number, type, quantity,
         base_quantity, unit_cost, total_cost, reference, reference_type, reference_id, movement_date,
         reason, created_by)
      VALUES (pr.business_id, it.product_id, it.variant_id, pr.warehouse_id, it.batch_id, bnum,
        'return_out', it.quantity, it.quantity, it.unit_cost, it.quantity * it.unit_cost,
        pr.return_number, 'purchase_return', pr.id, pr.return_date, pr.reason, pr.created_by);
      amount := amount + (it.quantity * it.unit_cost);
    END IF;
  END LOOP;
  UPDATE public.purchase_returns SET status = 'posted', total = amount WHERE id = _return_id;
  IF amount > 0 THEN
    INSERT INTO public.supplier_credits (business_id, supplier_id, purchase_return_id, amount, status, notes)
    VALUES (pr.business_id, pr.supplier_id, pr.id, amount, 'open', 'Credit from return ' || pr.return_number);
  END IF;
  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (pr.business_id, auth.uid(), 'purchase_return', 'purchasing', pr.return_number,
          jsonb_build_object('amount', amount));
END;
$function$;
REVOKE ALL ON FUNCTION public.post_purchase_return(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_purchase_return(uuid) TO authenticated, service_role;

-- Enforce purchase-order and receipt-line identity across business boundaries.
CREATE OR REPLACE FUNCTION public.guard_purchase_line_variant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  po_item uuid;
  po_variant uuid;
  po_product uuid;
  po_business uuid;
  po_id uuid;
  receipt_business uuid;
  receipt_po uuid;
BEGIN
  IF NEW.variant_id IS NULL THEN
    IF EXISTS (
      SELECT 1 FROM public.product_variants v
       WHERE v.product_id = NEW.product_id AND v.business_id = NEW.business_id
         AND COALESCE(v.status, 'active') <> 'archived'
    ) THEN
      RAISE EXCEPTION 'Choose a variant';
    END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.product_variants v
     WHERE v.id = NEW.variant_id AND v.product_id = NEW.product_id AND v.business_id = NEW.business_id
  ) THEN
    RAISE EXCEPTION 'Variant does not belong to this item';
  END IF;

  IF TG_TABLE_NAME = 'purchase_order_items' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.purchase_orders po
       WHERE po.id = NEW.purchase_order_id AND po.business_id = NEW.business_id
    ) OR NOT EXISTS (
      SELECT 1 FROM public.products p
       WHERE p.id = NEW.product_id AND p.business_id = NEW.business_id
    ) THEN
      RAISE EXCEPTION 'Purchase order line must belong to this business';
    END IF;
  ELSIF TG_TABLE_NAME = 'goods_receipt_items' THEN
    SELECT gr.business_id, gr.purchase_order_id INTO receipt_business, receipt_po
      FROM public.goods_receipts gr WHERE gr.id = NEW.receipt_id;
    IF NOT FOUND OR receipt_business IS DISTINCT FROM NEW.business_id THEN
      RAISE EXCEPTION 'Receipt line must belong to this business';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.products p WHERE p.id = NEW.product_id AND p.business_id = NEW.business_id
    ) THEN
      RAISE EXCEPTION 'Receipt product must belong to this business';
    END IF;
    po_item := NULLIF(to_jsonb(NEW)->>'purchase_order_item_id', '')::uuid;
    IF po_item IS NOT NULL THEN
      SELECT poi.variant_id, poi.product_id, poi.business_id, poi.purchase_order_id
        INTO po_variant, po_product, po_business, po_id
        FROM public.purchase_order_items poi
        JOIN public.purchase_orders po ON po.id = poi.purchase_order_id
       WHERE poi.id = po_item AND po.business_id = NEW.business_id;
      IF NOT FOUND
         OR po_business IS DISTINCT FROM NEW.business_id
         OR po_product IS DISTINCT FROM NEW.product_id
         OR po_variant IS DISTINCT FROM NEW.variant_id
         OR receipt_po IS DISTINCT FROM po_id THEN
        RAISE EXCEPTION 'Receipt line must match a purchase-order line in the same business';
      END IF;
    ELSIF receipt_po IS NOT NULL THEN
      RAISE EXCEPTION 'A purchase-order receipt line must reference its order line';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE EXECUTE ON FUNCTION public.guard_purchase_line_variant() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_guard_po_item_variant ON public.purchase_order_items;
CREATE TRIGGER trg_guard_po_item_variant
  BEFORE INSERT OR UPDATE OF business_id, purchase_order_id, product_id, variant_id
  ON public.purchase_order_items FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_line_variant();
DROP TRIGGER IF EXISTS trg_guard_gr_item_variant ON public.goods_receipt_items;
CREATE TRIGGER trg_guard_gr_item_variant
  BEFORE INSERT OR UPDATE OF business_id, receipt_id, product_id, variant_id, purchase_order_item_id
  ON public.goods_receipt_items FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_line_variant();

-- Former members cannot retain self-service visibility into employee or payroll rows.
-- Restrict cash ledgers and register close/reopen fields to authorized roles.
DROP POLICY IF EXISTS "members insert" ON public.cash_transactions;
DROP POLICY IF EXISTS "members update" ON public.cash_transactions;
DROP POLICY IF EXISTS "members delete" ON public.cash_transactions;
CREATE POLICY "finance roles insert cash transactions" ON public.cash_transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    amount > 0
    AND type IN ('cash_in', 'cash_out')
    AND (
      public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant')
      OR (
        public.business_role(business_id)::text = 'cashier'
        AND created_by = (select auth.uid())
        AND transaction_date = CURRENT_DATE
        AND EXISTS (
          SELECT 1 FROM public.cash_registers r
           WHERE r.business_id = cash_transactions.business_id
             AND r.assigned_user = (select auth.uid())
             AND r.status = 'open'
        )
      )
    )
  );
CREATE POLICY "finance roles update cash transactions" ON public.cash_transactions
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'));
CREATE POLICY "managers delete cash transactions" ON public.cash_transactions
  FOR DELETE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));

DROP POLICY IF EXISTS "cash_registers_insert" ON public.cash_registers;
DROP POLICY IF EXISTS "cash_registers_update" ON public.cash_registers;
DROP POLICY IF EXISTS "cash_registers_delete" ON public.cash_registers;
CREATE POLICY "cash roles open registers" ON public.cash_registers
  FOR INSERT TO authenticated
  WITH CHECK (
    public.business_role(business_id)::text IN ('owner', 'admin', 'manager')
    OR (
      public.business_role(business_id)::text = 'cashier'
      AND assigned_user = (select auth.uid())
      AND created_by = (select auth.uid())
    )
  );
CREATE POLICY "finance roles update registers" ON public.cash_registers
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'));
CREATE POLICY "managers delete registers" ON public.cash_registers
  FOR DELETE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));

DROP POLICY IF EXISTS "register_movements_insert" ON public.register_movements;
DROP POLICY IF EXISTS "register_movements_update" ON public.register_movements;
DROP POLICY IF EXISTS "register_movements_delete" ON public.register_movements;
CREATE POLICY "assigned cash roles record register movements" ON public.register_movements
  FOR INSERT TO authenticated
  WITH CHECK (
    amount > 0
    AND (
      public.business_role(business_id)::text IN ('owner', 'admin', 'manager')
      OR (
        public.business_role(business_id)::text = 'cashier'
        AND EXISTS (
          SELECT 1 FROM public.cash_registers r
           WHERE r.id = register_id
             AND r.business_id = register_movements.business_id
             AND r.assigned_user = (select auth.uid())
             AND r.status = 'open'
        )
      )
    )
  );
CREATE POLICY "finance roles update register movements" ON public.register_movements
  FOR UPDATE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'))
  WITH CHECK (public.business_role(business_id)::text IN ('owner', 'admin', 'manager', 'accountant'));
CREATE POLICY "managers delete register movements" ON public.register_movements
  FOR DELETE TO authenticated
  USING (public.business_role(business_id)::text IN ('owner', 'admin', 'manager'));

CREATE OR REPLACE FUNCTION public.guard_cash_register_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  actor_role text;
  close_authorized boolean := COALESCE(current_setting('daraven.close_register', true), '0') = '1';
BEGIN
  actor_role := public.business_role(NEW.business_id)::text;
  IF TG_OP = 'INSERT' THEN
    IF actor_role IN ('owner', 'admin', 'manager') THEN RETURN NEW; END IF;
    IF actor_role = 'cashier'
       AND NEW.assigned_user = (select auth.uid())
       AND NEW.created_by = (select auth.uid()) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Only authorized register roles can open a till';
  END IF;

  IF NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.assigned_user IS DISTINCT FROM OLD.assigned_user
     OR NEW.opening_cash IS DISTINCT FROM OLD.opening_cash THEN
    RAISE EXCEPTION 'Register ownership and opening cash cannot be changed after opening';
  END IF;
  IF OLD.status = 'closed' AND NEW.status = 'open' THEN
    RAISE EXCEPTION 'Closed registers cannot be reopened; open a new register';
  END IF;
  IF (NEW.status, NEW.closed_at, NEW.expected_cash, NEW.actual_cash, NEW.variance, NEW.variance_reason)
     IS DISTINCT FROM
     (OLD.status, OLD.closed_at, OLD.expected_cash, OLD.actual_cash, OLD.variance, OLD.variance_reason)
     AND NOT close_authorized THEN
    RAISE EXCEPTION 'Use the audited register close action to change register totals';
  END IF;
  IF close_authorized
     AND NOT (
       actor_role IN ('owner', 'admin', 'manager', 'accountant')
       OR (actor_role = 'cashier' AND NEW.assigned_user = (select auth.uid()))
     ) THEN
    RAISE EXCEPTION 'This role cannot close the assigned register';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_cash_register_fields() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_cash_register_fields_trg ON public.cash_registers;
CREATE TRIGGER guard_cash_register_fields_trg
  BEFORE INSERT OR UPDATE ON public.cash_registers
  FOR EACH ROW EXECUTE FUNCTION public.guard_cash_register_fields();

CREATE OR REPLACE FUNCTION public.close_register(_register_id uuid, _actual numeric, _reason text)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  reg public.cash_registers%ROWTYPE;
  expected numeric;
  var numeric;
  actor_role text;
BEGIN
  SELECT * INTO reg FROM public.cash_registers WHERE id = _register_id FOR UPDATE;
  IF reg.id IS NULL THEN RAISE EXCEPTION 'Register not found'; END IF;
  actor_role := public.business_role(reg.business_id)::text;
  IF NOT (
    COALESCE(actor_role, '') IN ('owner', 'admin', 'manager', 'accountant')
    OR (COALESCE(actor_role, '') = 'cashier' AND reg.assigned_user = (select auth.uid()))
  ) THEN
    RAISE EXCEPTION 'Only an authorized manager or assigned cashier can close this register';
  END IF;
  IF reg.status <> 'open' THEN RAISE EXCEPTION 'Register is already closed'; END IF;
  SELECT reg.opening_cash
    + COALESCE((SELECT SUM(CASE WHEN is_refund THEN -amount ELSE amount END)
                  FROM public.sale_payments WHERE register_id = reg.id AND method = 'cash'), 0)
    + COALESCE((SELECT SUM(CASE WHEN type IN ('cash_in', 'float') THEN amount ELSE -amount END)
                  FROM public.register_movements WHERE register_id = reg.id), 0)
    INTO expected;
  var := COALESCE(_actual, 0) - expected;
  IF ABS(var) > 0.009 AND (_reason IS NULL OR _reason = '') THEN
    RAISE EXCEPTION 'A reason is required when the counted cash does not match';
  END IF;
  PERFORM set_config('daraven.close_register', '1', true);
  UPDATE public.cash_registers
     SET status = 'closed', closed_at = now(), expected_cash = expected,
         actual_cash = _actual, variance = var, variance_reason = _reason, updated_at = now()
   WHERE id = reg.id;
  PERFORM set_config('daraven.close_register', '0', true);
  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (reg.business_id, auth.uid(), 'register_closed', 'sales', reg.name,
          jsonb_build_object('expected', expected, 'actual', _actual, 'variance', var, 'reason', _reason));
  RETURN var;
END;
$function$;
REVOKE ALL ON FUNCTION public.close_register(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_register(uuid, numeric, text) TO authenticated, service_role;

-- Enforce business-scoped, one-time, exact-value QR settlement inside the sale transaction.
CREATE OR REPLACE FUNCTION public.guard_pos_qr_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  sale_row public.sales%ROWTYPE;
  qr_row public.pos_qrph_payments%ROWTYPE;
  ref text;
  affected integer;
BEGIN
  IF TG_OP <> 'INSERT' OR COALESCE(NEW.is_refund, false) THEN RETURN NEW; END IF;
  IF lower(COALESCE(NEW.method, '')) <> 'digital_wallet' THEN RETURN NEW; END IF;
  ref := COALESCE(NEW.reference, '');
  IF ref !~ '^(pi|pay)_[A-Za-z0-9_-]+$' THEN RETURN NEW; END IF;

  SELECT * INTO sale_row FROM public.sales
   WHERE id = NEW.sale_id AND business_id = NEW.business_id FOR UPDATE;
  IF sale_row.id IS NULL THEN
    RAISE EXCEPTION 'POS QR payment must be tied to a saved sale';
  END IF;
  SELECT * INTO qr_row FROM public.pos_qrph_payments
   WHERE business_id = NEW.business_id
     AND (payment_intent_id = ref OR paymongo_payment_id = ref)
   FOR UPDATE;
  IF qr_row.id IS NULL
     OR qr_row.status <> 'paid'
     OR qr_row.amount_centavos <> ROUND(NEW.amount * 100)::integer
     OR qr_row.amount_centavos <> ROUND(sale_row.total * 100)::integer
     OR (qr_row.sale_id IS NOT NULL AND qr_row.sale_id <> sale_row.id) THEN
    RAISE EXCEPTION 'Verified QR payment must exactly match this sale total';
  END IF;
  UPDATE public.pos_qrph_payments
     SET sale_id = sale_row.id
   WHERE id = qr_row.id AND (sale_id IS NULL OR sale_id = sale_row.id);
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected = 0 THEN RAISE EXCEPTION 'This QR payment has already been used'; END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_pos_qr_payment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_pos_qr_payment_trg ON public.sale_payments;
CREATE TRIGGER guard_pos_qr_payment_trg
  BEFORE INSERT ON public.sale_payments
  FOR EACH ROW EXECUTE FUNCTION public.guard_pos_qr_payment();

NOTIFY pgrst, 'reload schema';