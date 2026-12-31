-- Ordered copy of drizzle/migrations/0060_close_selected_payment_and_trial_gaps.sql
-- Part of reconstructed Daraven migration suite for pjbnnblwmwnijfhgqyeq

CREATE OR REPLACE FUNCTION public.guard_pos_qr_payment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  sale_row public.sales%ROWTYPE;
  qr_row public.pos_qrph_payments%ROWTYPE;
  ref text;
  affected integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NOT COALESCE(OLD.is_refund, false)
       AND lower(COALESCE(OLD.method, '')) = 'digital_wallet'
       AND COALESCE(OLD.reference, '') ~ '^(pi|pay)_[A-Za-z0-9_-]+$'
       AND (NEW.business_id IS DISTINCT FROM OLD.business_id
         OR NEW.sale_id IS DISTINCT FROM OLD.sale_id
         OR NEW.reference IS DISTINCT FROM OLD.reference
         OR NEW.amount IS DISTINCT FROM OLD.amount
         OR NEW.method IS DISTINCT FROM OLD.method
         OR NEW.is_refund IS DISTINCT FROM OLD.is_refund) THEN
      RAISE EXCEPTION 'Verified QR payment details cannot be changed';
    END IF;
  END IF;
  IF COALESCE(NEW.is_refund, false) THEN RETURN NEW; END IF;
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
      AND (payment_intent_id = ref OR paymongo_payment_id = ref) FOR UPDATE;
  IF qr_row.id IS NULL OR qr_row.status <> 'paid'
     OR qr_row.amount_centavos <> ROUND(NEW.amount * 100)::integer
     OR qr_row.amount_centavos <> ROUND(sale_row.total * 100)::integer
     OR (qr_row.sale_id IS NOT NULL AND qr_row.sale_id <> sale_row.id) THEN
    RAISE EXCEPTION 'Verified QR payment must exactly match this sale total';
  END IF;
  UPDATE public.pos_qrph_payments SET sale_id = sale_row.id
    WHERE id = qr_row.id AND (sale_id IS NULL OR sale_id = sale_row.id);
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected = 0 THEN RAISE EXCEPTION 'This QR payment has already been used'; END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_pos_qr_payment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_pos_qr_payment_trg ON public.sale_payments;
CREATE TRIGGER guard_pos_qr_payment_trg BEFORE INSERT OR UPDATE ON public.sale_payments
  FOR EACH ROW EXECUTE FUNCTION public.guard_pos_qr_payment();
DO $migration$
DECLARE old_definition text; new_definition text;
BEGIN
  SELECT pg_get_functiondef('public.enforce_team_seat_limit()'::regprocedure) INTO old_definition;
  new_definition := replace(old_definition,
    'AND s.status IN (''trialing'', ''active'', ''past_due'')',
    'AND s.status IN (''trialing'', ''active'', ''past_due'') AND NOT (s.status = ''trialing'' AND s.trial_ends_at IS NOT NULL AND s.trial_ends_at <= now())');
  IF new_definition = old_definition THEN RAISE EXCEPTION 'Seat limit function did not match expected subscription guard'; END IF;
  EXECUTE new_definition;
END;
$migration$;
NOTIFY pgrst, 'reload schema';