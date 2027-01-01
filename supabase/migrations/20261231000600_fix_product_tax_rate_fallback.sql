-- Fix PostgreSQL 23514 false mismatch when taxable products store the default tax_rate = 0.
-- Keeps explicit exempt/zero-rated/non-VAT lines strictly at 0%, while falling back to
-- business_settings.tax_rate for taxable items whose product rate is 0 or NULL.
-- Also safely backfills existing taxable products with rate 0 to match their business rate.

CREATE OR REPLACE FUNCTION public.validate_sale_tax_for_items(
  _sale_id uuid,
  _business_id uuid,
  _subtotal numeric,
  _discount_type text,
  _discount_value numeric,
  _submitted_tax numeric,
  _tax_inclusive boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  bs public.business_settings%ROWTYPE;
  item_discount numeric;
  after_line_discount numeric;
  order_discount numeric;
  taxable numeric;
  discount_scale numeric;
  line_tax numeric;
  expected_tax numeric;
  tax_tolerance constant numeric := 0.02;
BEGIN
  IF COALESCE(_tax_inclusive, false)
     OR NOT EXISTS (SELECT 1 FROM public.sale_items WHERE sale_id = _sale_id) THEN
    RETURN;
  END IF;

  SELECT * INTO bs
  FROM public.business_settings
  WHERE business_id = _business_id;

  SELECT ROUND(COALESCE(SUM(ROUND(COALESCE(discount, 0), 2)), 0), 2)
  INTO item_discount
  FROM public.sale_items
  WHERE sale_id = _sale_id;

  after_line_discount := GREATEST(
    ROUND(COALESCE(_subtotal, 0) - item_discount, 2),
    0
  );
  IF COALESCE(_discount_type, 'amount') = 'percent' THEN
    order_discount := ROUND(
      after_line_discount * LEAST(GREATEST(COALESCE(_discount_value, 0), 0), 100) / 100,
      2
    );
  ELSE
    order_discount := ROUND(
      LEAST(GREATEST(COALESCE(_discount_value, 0), 0), after_line_discount),
      2
    );
  END IF;
  taxable := GREATEST(after_line_discount - order_discount, 0);
  discount_scale := CASE
    WHEN after_line_discount > 0 THEN taxable / after_line_discount
    ELSE 1
  END;

  SELECT COALESCE(SUM(
    ROUND(
      GREATEST(
        ROUND(COALESCE(si.quantity, 0) * COALESCE(si.unit_price, 0), 2)
          - ROUND(COALESCE(si.discount, 0), 2),
        0
      )
      * CASE
          WHEN upper(COALESCE(
            NULLIF(btrim(si.tax_type), ''),
            NULLIF(btrim(p.default_tax_type), ''),
            'VAT'
          )) IN ('VAT_EXEMPT', 'ZERO_RATED', 'NON_VAT', 'EXEMPT') THEN 0
          ELSE GREATEST(COALESCE(NULLIF(p.tax_rate, 0), bs.tax_rate, 0), 0)
        END / 100,
      2
    )
  ), 0)
  INTO line_tax
  FROM public.sale_items si
  LEFT JOIN public.products p
    ON p.id = si.product_id
   AND p.business_id = _business_id
  WHERE si.sale_id = _sale_id;

  expected_tax := ROUND(line_tax * discount_scale, 2);
  IF ABS(COALESCE(_submitted_tax, 0) - expected_tax) > tax_tolerance THEN
    RAISE EXCEPTION
      'Tax % does not match expected product-rate tax % on a taxable amount of %',
      ROUND(COALESCE(_submitted_tax, 0), 2),
      expected_tax,
      taxable
      USING ERRCODE = 'check_violation';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_sale_tax_for_items(
  uuid, uuid, numeric, text, numeric, numeric, boolean
) FROM PUBLIC, anon, authenticated;

-- Backfill existing taxable products with default rate 0 to match their shop's configured rate.
-- Leaves exempt, zero-rated, non-VAT, and custom-rate products untouched.
UPDATE public.products p
   SET tax_rate = bs.tax_rate
  FROM public.business_settings bs
 WHERE bs.business_id = p.business_id
   AND COALESCE(bs.tax_rate, 0) > 0
   AND COALESCE(p.tax_rate, 0) = 0
   AND upper(COALESCE(NULLIF(btrim(p.default_tax_type), ''), 'VAT'))
       NOT IN ('VAT_EXEMPT', 'ZERO_RATED', 'NON_VAT', 'EXEMPT');

NOTIFY pgrst, 'reload schema';
