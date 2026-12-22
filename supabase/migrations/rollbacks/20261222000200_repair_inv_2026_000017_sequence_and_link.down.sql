-- Rollback for 20261222000200_repair_inv_2026_000017_sequence_and_link.sql
-- Reverts INV-2026-000017 back to INV-2026-000018 only when INV-2026-000018 does not exist.

DO $$
DECLARE
  v_rec record;
  v_has_converted_cols boolean;
  v_has_movements_table boolean;
  v_has_snapshots_table boolean;
  v_has_doc_sequences boolean;
  v_has_scope_cols boolean;
  v_max_inv_seq integer;
  v_terms_prefix constant text := '__DARAVEN_INV_V1__:';
  v_terms_json jsonb;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'invoices'
      AND column_name = 'converted_invoice_number'
  ) INTO v_has_converted_cols;

  v_has_movements_table := to_regclass('public.inventory_movements') IS NOT NULL;
  v_has_snapshots_table := to_regclass('public.document_tax_snapshots') IS NOT NULL;
  v_has_doc_sequences := to_regclass('public.doc_sequences') IS NOT NULL;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'doc_sequences'
      AND column_name = 'scope_type'
  ) INTO v_has_scope_cols;

  FOR v_rec IN
    SELECT
      inv.id AS inv_id,
      inv.business_id,
      qt.id AS qt_id,
      qt.terms AS qt_terms
    FROM public.invoices inv
    JOIN public.invoices qt
      ON qt.business_id = inv.business_id
     AND qt.invoice_number = 'QT-2026-000001'
    WHERE inv.invoice_number = 'INV-2026-000017'
      AND NOT EXISTS (
        SELECT 1 FROM public.invoices dup
        WHERE dup.business_id = inv.business_id
          AND dup.invoice_number = 'INV-2026-000018'
      )
  LOOP
    UPDATE public.invoices
    SET invoice_number = 'INV-2026-000018'
    WHERE id = v_rec.inv_id AND business_id = v_rec.business_id;

    IF v_rec.qt_terms IS NOT NULL AND left(v_rec.qt_terms, length(v_terms_prefix)) = v_terms_prefix THEN
      v_terms_json := substr(v_rec.qt_terms, length(v_terms_prefix) + 1)::jsonb;
      v_terms_json := jsonb_set(v_terms_json, '{convertedInvoiceNumber}', to_jsonb('INV-2026-000018'::text), true);
      UPDATE public.invoices
      SET terms = v_terms_prefix || v_terms_json::text
      WHERE id = v_rec.qt_id AND business_id = v_rec.business_id;
    END IF;

    IF v_has_converted_cols THEN
      EXECUTE
        'UPDATE public.invoices
         SET converted_invoice_number = ''INV-2026-000018''
         WHERE id = $1 AND business_id = $2'
      USING v_rec.qt_id, v_rec.business_id;
    END IF;

    IF v_has_movements_table THEN
      UPDATE public.inventory_movements
      SET reference = 'INV-2026-000018'
      WHERE business_id = v_rec.business_id
        AND reference = 'INV-2026-000017';
    END IF;

    IF v_has_snapshots_table THEN
      EXECUTE
        'UPDATE public.document_tax_snapshots
         SET document_number = ''INV-2026-000018''
         WHERE business_id = $1 AND document_number = ''INV-2026-000017'''
      USING v_rec.business_id;
    END IF;

    IF v_has_doc_sequences THEN
      SELECT COALESCE(
        MAX(substring(invoice_number FROM '^INV-2026-([0-9]+)$')::integer),
        0
      )
      INTO v_max_inv_seq
      FROM public.invoices
      WHERE business_id = v_rec.business_id
        AND invoice_number ~ '^INV-2026-[0-9]+$';

      IF v_has_scope_cols THEN
        UPDATE public.doc_sequences
        SET last_number = v_max_inv_seq
        WHERE business_id = v_rec.business_id
          AND prefix = 'INV'
          AND year = 2026
          AND scope_type = 'business'
          AND scope_id IS NULL;
      END IF;
    END IF;
  END LOOP;
END;
$$;
