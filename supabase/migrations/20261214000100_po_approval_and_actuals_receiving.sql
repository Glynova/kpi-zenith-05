-- Idempotent migration for Purchase Order manager approval, supplier outreach tracking,
-- and actuals-based goods receipt settlement (updating stock, AP bill, and item catalog cost).

CREATE OR REPLACE FUNCTION public.enforce_po_approval()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  post_approval_statuses text[] := ARRAY[
    'approved',
    'sent',
    'ordered',
    'partially_received',
    'received',
    'closed',
    'completed'
  ];
  unapproved_statuses text[] := ARRAY['draft', 'pending_approval', 'cancelled'];
  threshold numeric;
  v_role text;
BEGIN
  SELECT COALESCE(po_approval_threshold, 0)
    INTO threshold
    FROM public.business_settings
   WHERE business_id = NEW.business_id;

  IF NEW.status = ANY(post_approval_statuses)
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status) THEN
    v_role := public.business_role(NEW.business_id)::text;

    -- Entering post-approval lifecycle from an unapproved state requires owner/admin/manager.
    IF TG_OP = 'INSERT' OR COALESCE(OLD.status, 'pending_approval') = ANY(unapproved_statuses) THEN
      IF v_role NOT IN ('owner', 'admin', 'manager') THEN
        RAISE EXCEPTION 'Only an owner, admin, or manager can approve purchase orders';
      END IF;
      IF COALESCE(threshold, 0) > 0
         AND COALESCE(NEW.total, 0) >= threshold
         AND NEW.status = 'approved'
         AND (TG_OP = 'INSERT' OR COALESCE(OLD.status, '') NOT IN ('pending_approval', 'approved')) THEN
        RAISE EXCEPTION 'Orders of % or more must be submitted for approval first', threshold;
      END IF;
      IF NEW.approved_by IS NULL THEN
        NEW.approved_by := auth.uid();
      END IF;
      IF NEW.approved_at IS NULL THEN
        NEW.approved_at := now();
      END IF;
    ELSE
      -- Once already approved, operational staff with write access may send, confirm, receive, or close short.
      IF NOT public.can_write_business(NEW.business_id) THEN
        RAISE EXCEPTION 'Not allowed to update this purchase order';
      END IF;
    END IF;
  END IF;

  IF NEW.status = 'sent'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status)
     AND NEW.sent_at IS NULL THEN
    NEW.sent_at := now();
  END IF;

  IF NEW.status = 'closed'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status)
     AND NEW.closed_at IS NULL THEN
    NEW.closed_at := now();
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.enforce_po_approval() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.confirm_goods_receipt(_receipt_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  gr public.goods_receipts%ROWTYPE;
  po public.purchase_orders%ROWTYPE;
  it record;
  bid uuid;
  batch uuid;
  terms text;
  due date;
  payable numeric := 0;
  remaining numeric;
  s text;
  stock_unit text;
  v_entered_unit text;
  v_from text;
  v_to text;
  factor numeric;
  entered_received numeric;
  entered_damaged numeric;
  entered_rejected numeric;
  received_base numeric;
  damaged_base numeric;
  rejected_base numeric;
  accepted_base numeric;
  stock_unit_cost numeric;
BEGIN
  SELECT * INTO gr FROM public.goods_receipts WHERE id = _receipt_id FOR UPDATE;
  IF gr.id IS NULL THEN RAISE EXCEPTION 'Goods receipt not found'; END IF;
  IF NOT public.can_write_business(gr.business_id) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF gr.status <> 'draft' THEN RAISE EXCEPTION 'Only draft receipts can be confirmed'; END IF;
  bid := gr.business_id;

  FOR it IN
    SELECT * FROM public.goods_receipt_items
     WHERE receipt_id = _receipt_id
     ORDER BY id
     FOR UPDATE
  LOOP
    SELECT p.unit INTO stock_unit
      FROM public.products p
     WHERE p.id = it.product_id AND p.business_id = bid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Received item does not belong to this business'; END IF;

    v_entered_unit := COALESCE(NULLIF(it.entered_unit, ''), NULLIF(it.unit, ''), stock_unit);
    entered_received := COALESCE(it.entered_received_quantity, it.received_quantity, 0);
    entered_damaged := COALESCE(it.entered_damaged_quantity, it.damaged_quantity, 0);
    entered_rejected := COALESCE(it.entered_rejected_quantity, it.rejected_quantity, 0);

    v_from := lower(btrim(v_entered_unit));
    v_to := lower(btrim(stock_unit));
    factor := NULL;

    IF v_from = v_to THEN
      factor := 1;
    ELSE
      SELECT c.factor INTO factor
        FROM public.unit_conversions c
       WHERE c.business_id = bid
         AND lower(btrim(c.from_unit)) = v_from
         AND lower(btrim(c.to_unit)) = v_to
         AND (c.product_id IS NULL OR c.product_id = it.product_id)
         AND (c.variant_id IS NULL OR c.variant_id = it.variant_id)
       ORDER BY CASE
         WHEN c.variant_id IS NOT NULL THEN 0
         WHEN c.product_id IS NOT NULL THEN 1
         ELSE 2
       END
       LIMIT 1;

      IF factor IS NULL THEN
        SELECT 1 / c.factor INTO factor
          FROM public.unit_conversions c
         WHERE c.business_id = bid
           AND lower(btrim(c.to_unit)) = v_from
           AND lower(btrim(c.from_unit)) = v_to
           AND (c.product_id IS NULL OR c.product_id = it.product_id)
           AND (c.variant_id IS NULL OR c.variant_id = it.variant_id)
         ORDER BY CASE
           WHEN c.variant_id IS NOT NULL THEN 0
           WHEN c.product_id IS NOT NULL THEN 1
           ELSE 2
         END
         LIMIT 1;
      END IF;

      -- Built-in metric mass & volume fallbacks matching src/lib/units.ts
      IF factor IS NULL THEN
        IF v_from IN ('g', 'gram', 'grams') AND v_to IN ('kg', 'kilogram', 'kilograms') THEN factor := 0.001;
        ELSIF v_from IN ('kg', 'kilogram', 'kilograms') AND v_to IN ('g', 'gram', 'grams') THEN factor := 1000;
        ELSIF v_from IN ('mg', 'milligram', 'milligrams') AND v_to IN ('kg', 'kilogram', 'kilograms') THEN factor := 0.000001;
        ELSIF v_from IN ('kg', 'kilogram', 'kilograms') AND v_to IN ('mg', 'milligram', 'milligrams') THEN factor := 1000000;
        ELSIF v_from IN ('mg', 'milligram', 'milligrams') AND v_to IN ('g', 'gram', 'grams') THEN factor := 0.001;
        ELSIF v_from IN ('g', 'gram', 'grams') AND v_to IN ('mg', 'milligram', 'milligrams') THEN factor := 1000;
        ELSIF v_from IN ('ml', 'milliliter', 'milliliters') AND v_to IN ('l', 'liter', 'liters', 'litre', 'litres') THEN factor := 0.001;
        ELSIF v_from IN ('l', 'liter', 'liters', 'litre', 'litres') AND v_to IN ('ml', 'milliliter', 'milliliters') THEN factor := 1000;
        ELSIF v_from IN ('pc', 'pcs', 'piece', 'pieces') AND v_to IN ('pc', 'pcs', 'piece', 'pieces') THEN factor := 1;
        ELSIF v_from IN ('dozen', 'doz') AND v_to IN ('pc', 'pcs', 'piece', 'pieces') THEN factor := 12;
        END IF;
      END IF;

      IF factor IS NULL OR factor <= 0 THEN
        RAISE EXCEPTION 'No unit conversion from % to % for %', v_entered_unit, stock_unit, it.product_id;
      END IF;
    END IF;

    received_base := round(entered_received * factor, 3);
    damaged_base := round(entered_damaged * factor, 3);
    rejected_base := round(entered_rejected * factor, 3);
    accepted_base := round(GREATEST(entered_received - entered_damaged - entered_rejected, 0) * factor, 3);
    stock_unit_cost := it.unit_cost / factor;

    UPDATE public.goods_receipt_items
       SET entered_received_quantity = entered_received,
           entered_damaged_quantity = entered_damaged,
           entered_rejected_quantity = entered_rejected,
           entered_unit = v_entered_unit,
           received_quantity = received_base,
           damaged_quantity = damaged_base,
           rejected_quantity = rejected_base,
           accepted_quantity = accepted_base,
           unit = stock_unit,
           unit_cost = stock_unit_cost
     WHERE id = it.id;

    IF accepted_base > 0 THEN
      batch := NULL;
      IF it.batch_number IS NOT NULL AND it.batch_number <> '' THEN
        SELECT id INTO batch FROM public.batches
         WHERE business_id = bid AND product_id = it.product_id
           AND variant_id IS NOT DISTINCT FROM it.variant_id
           AND warehouse_id IS NOT DISTINCT FROM gr.warehouse_id
           AND batch_number = it.batch_number
         LIMIT 1;
        IF batch IS NULL THEN
          INSERT INTO public.batches (business_id, product_id, variant_id, warehouse_id, supplier_id,
            batch_number, manufactured_date, expiry_date, quantity, remaining_quantity, unit_cost, status)
          VALUES (bid, it.product_id, it.variant_id, gr.warehouse_id, gr.supplier_id,
            it.batch_number, it.manufactured_date, it.expiry_date,
            accepted_base, accepted_base, stock_unit_cost, 'active')
          RETURNING id INTO batch;
        ELSE
          UPDATE public.batches
             SET quantity = COALESCE(quantity,0) + accepted_base,
                 remaining_quantity = COALESCE(remaining_quantity,0) + accepted_base,
                 unit_cost = stock_unit_cost,
                 expiry_date = COALESCE(it.expiry_date, expiry_date),
                 updated_at = now()
           WHERE id = batch;
        END IF;
      END IF;

      INSERT INTO public.inventory_movements
        (business_id, product_id, variant_id, warehouse_id, batch_id, batch_number, type, quantity, base_quantity,
         unit, unit_cost, total_cost, reference, reference_type, reference_id, movement_date, notes, created_by)
      VALUES (bid, it.product_id, it.variant_id, gr.warehouse_id, batch, it.batch_number, 'purchase',
         accepted_base, accepted_base, stock_unit, stock_unit_cost,
         accepted_base * stock_unit_cost, gr.receipt_number, 'goods_receipt', gr.id,
         gr.receipt_date, 'Goods receipt ' || gr.receipt_number, gr.received_by);

      payable := payable + (GREATEST(entered_received - entered_damaged - entered_rejected, 0) * it.unit_cost);

      INSERT INTO public.supplier_price_history
        (business_id, supplier_id, product_id, variant_id, price, currency, source, reference, effective_date, created_by)
      VALUES (bid, gr.supplier_id, it.product_id, it.variant_id, stock_unit_cost, NULL,
        'goods_receipt', gr.receipt_number, gr.receipt_date, gr.received_by);

      UPDATE public.supplier_products
        SET last_purchase_price = stock_unit_cost, last_purchase_date = gr.receipt_date, updated_at = now()
        WHERE business_id = bid AND supplier_id = gr.supplier_id AND product_id = it.product_id;

      -- Actual delivered cost becomes the source of truth for item cost
      UPDATE public.products
        SET cost_price = round(stock_unit_cost, 2), updated_at = now()
        WHERE id = it.product_id AND business_id = bid;
    END IF;

    IF it.purchase_order_item_id IS NOT NULL THEN
      UPDATE public.purchase_order_items
        SET received_quantity = COALESCE(received_quantity,0) + accepted_base,
            damaged_quantity = COALESCE(damaged_quantity,0) + damaged_base,
            rejected_quantity = COALESCE(rejected_quantity,0) + rejected_base
        WHERE id = it.purchase_order_item_id;
    END IF;
  END LOOP;

  UPDATE public.goods_receipts SET status = 'confirmed', confirmed_at = now() WHERE id = _receipt_id;

  IF gr.purchase_order_id IS NOT NULL THEN
    SELECT * INTO po FROM public.purchase_orders WHERE id = gr.purchase_order_id;
    SELECT COALESCE(SUM(GREATEST(quantity - COALESCE(received_quantity,0) - COALESCE(damaged_quantity,0) - COALESCE(rejected_quantity,0), 0)), 0)
      INTO remaining FROM public.purchase_order_items WHERE purchase_order_id = po.id;
    s := CASE WHEN remaining <= 0 THEN 'received' ELSE 'partially_received' END;
    UPDATE public.purchase_orders SET status = s WHERE id = po.id;
    terms := COALESCE(po.payment_terms, (SELECT payment_terms FROM public.suppliers WHERE id = gr.supplier_id), 'due_on_receipt');
  ELSE
    terms := COALESCE((SELECT payment_terms FROM public.suppliers WHERE id = gr.supplier_id), 'due_on_receipt');
  END IF;

  IF payable > 0 THEN
    due := gr.receipt_date + public.payment_terms_days(terms);
    INSERT INTO public.accounts_payable (business_id, supplier_id, purchase_order_id, amount, paid, due_date, status, notes)
    VALUES (bid, gr.supplier_id, gr.purchase_order_id, round(payable, 2), 0, due, 'open',
            COALESCE(NULLIF(gr.reference, ''), 'Goods receipt ' || gr.receipt_number));
  END IF;

  INSERT INTO public.audit_logs (business_id, user_id, action, module, record_id, new_value)
  VALUES (bid, auth.uid(), 'goods_received', 'purchasing', gr.receipt_number,
          jsonb_build_object('receipt', gr.receipt_number, 'amount', round(payable, 2)));
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_goods_receipt(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_goods_receipt(uuid) TO authenticated;
