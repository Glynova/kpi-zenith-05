-- Safe, idempotent repair for QT-2026-000001 -> INV-2026-000017 link & INV-2026-000018 sequence gap.
-- Execute in Supabase SQL Editor (or via migration runner).
-- Checks schema column existence dynamically so it works whether or not
-- 20261222000100_erp_doc_sequences_and_quote_conversion.sql has been applied yet.

DO $$
DECLARE
  v_rec record;
  v_has_converted_cols boolean;
  v_has_updated_at boolean;
  v_has_movements_table boolean;
  v_has_movements_notes boolean;
  v_has_snapshots_table boolean;
  v_has_doc_sequences boolean;
  v_has_scope_cols boolean;
  v_target_exists boolean;
  v_max_inv_seq integer;
  v_terms_prefix constant text := '__DARAVEN_INV_V1__:';
  v_terms_json jsonb;
  v_new_terms text;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'invoices'
      AND column_name = 'converted_invoice_number'
  ) INTO v_has_converted_cols;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'invoices'
      AND column_name = 'updated_at'
  ) INTO v_has_updated_at;

  v_has_movements_table := to_regclass('public.inventory_movements') IS NOT NULL;
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'inventory_movements'
      AND column_name = 'notes'
  ) INTO v_has_movements_notes;

  v_has_snapshots_table := to_regclass('public.document_tax_snapshots') IS NOT NULL;
  v_has_doc_sequences := to_regclass('public.doc_sequences') IS NOT NULL;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'doc_sequences'
      AND column_name = 'scope_type'
  ) INTO v_has_scope_cols;

  DECLARE
    v_match_sql text;
  BEGIN
    v_match_sql := $sql$
      SELECT
        inv.id AS inv_id,
        inv.business_id,
        inv.invoice_number AS old_inv_no,
        inv.terms AS inv_terms,
        qt.id AS qt_id,
        qt.invoice_number AS qt_no,
        qt.terms AS qt_terms
      FROM public.invoices inv
      JOIN public.invoices qt
        ON qt.business_id = inv.business_id
       AND qt.invoice_number = 'QT-2026-000001'
      WHERE inv.invoice_number = 'INV-2026-000018'
        AND (
          qt.terms LIKE '%INV-2026-000017%'
          OR inv.terms LIKE '%QT-2026-000001%'
    $sql$;

    IF v_has_converted_cols THEN
      v_match_sql := v_match_sql || $sql$
          OR qt.converted_invoice_number IN ('INV-2026-000017', 'INV-2026-000018')
          OR qt.converted_invoice_id = inv.id
      $sql$;
    END IF;

    v_match_sql := v_match_sql || ')';

    FOR v_rec IN EXECUTE v_match_sql
    LOOP
    -- Collision safety: never overwrite an existing INV-2026-000017 row.
    SELECT EXISTS (
      SELECT 1 FROM public.invoices
      WHERE business_id = v_rec.business_id
        AND invoice_number = 'INV-2026-000017'
    ) INTO v_target_exists;

    IF v_target_exists THEN
      RAISE NOTICE 'Skipping business %: INV-2026-000017 already exists.', v_rec.business_id;
      CONTINUE;
    END IF;

    -- 1. Rename INV-2026-000018 -> INV-2026-000017.
    IF v_has_updated_at THEN
      UPDATE public.invoices
      SET invoice_number = 'INV-2026-000017', updated_at = now()
      WHERE id = v_rec.inv_id AND business_id = v_rec.business_id;
    ELSE
      UPDATE public.invoices
      SET invoice_number = 'INV-2026-000017'
      WHERE id = v_rec.inv_id AND business_id = v_rec.business_id;
    END IF;

    -- 2. Re-align QT-2026-000001 metadata JSON & relational link columns (when present).
    IF v_rec.qt_terms IS NOT NULL AND left(v_rec.qt_terms, length(v_terms_prefix)) = v_terms_prefix THEN
      BEGIN
        v_terms_json := substr(v_rec.qt_terms, length(v_terms_prefix) + 1)::jsonb;
        v_terms_json := jsonb_set(v_terms_json, '{convertedInvoiceNumber}', to_jsonb('INV-2026-000017'::text), true);
        v_terms_json := jsonb_set(v_terms_json, '{convertedInvoiceId}', to_jsonb(v_rec.inv_id::text), true);
        v_new_terms := v_terms_prefix || v_terms_json::text;
      EXCEPTION WHEN others THEN
        v_new_terms := replace(v_rec.qt_terms, 'INV-2026-000018', 'INV-2026-000017');
      END;
    ELSE
      v_new_terms := replace(COALESCE(v_rec.qt_terms, ''), 'INV-2026-000018', 'INV-2026-000017');
    END IF;

    UPDATE public.invoices
    SET terms = NULLIF(v_new_terms, '')
    WHERE id = v_rec.qt_id AND business_id = v_rec.business_id;

    IF v_has_converted_cols THEN
      EXECUTE
        'UPDATE public.invoices
         SET converted_invoice_id = $1, converted_invoice_number = $2
         WHERE id = $3 AND business_id = $4'
      USING v_rec.inv_id, 'INV-2026-000017', v_rec.qt_id, v_rec.business_id;
    END IF;

    IF v_has_updated_at THEN
      UPDATE public.invoices
      SET updated_at = now()
      WHERE id = v_rec.qt_id AND business_id = v_rec.business_id;
    END IF;

    -- 3. Re-point inventory movement references from INV-2026-000018 -> INV-2026-000017.
    IF v_has_movements_table THEN
      IF v_has_movements_notes THEN
        UPDATE public.inventory_movements
        SET
          reference = 'INV-2026-000017',
          notes = CASE
            WHEN notes IS NULL THEN 'Sequence aligned from INV-2026-000018 to INV-2026-000017'
            ELSE replace(notes, 'INV-2026-000018', 'INV-2026-000017')
          END
        WHERE business_id = v_rec.business_id
          AND reference = 'INV-2026-000018';
      ELSE
        UPDATE public.inventory_movements
        SET reference = 'INV-2026-000017'
        WHERE business_id = v_rec.business_id
          AND reference = 'INV-2026-000018';
      END IF;
    END IF;

    -- 4. Re-point document tax snapshot references (if table exists).
    IF v_has_snapshots_table THEN
      EXECUTE
        'UPDATE public.document_tax_snapshots
         SET
           document_number = ''INV-2026-000017'',
           inputs_json = CASE
             WHEN inputs_json IS NOT NULL AND inputs_json ? ''invoiceNumber''
               THEN jsonb_set(inputs_json, ''{invoiceNumber}'', to_jsonb(''INV-2026-000017''::text), true)
             ELSE inputs_json
           END
         WHERE business_id = $1
           AND document_number = ''INV-2026-000018'''
      USING v_rec.business_id;
    END IF;

    -- 5. Re-align the business-scoped INV sequence counter for 2026 to the true highest existing INV-2026- number.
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
      ELSE
        UPDATE public.doc_sequences
        SET last_number = v_max_inv_seq
        WHERE business_id = v_rec.business_id
          AND prefix = 'INV'
          AND year = 2026;
      END IF;
    END IF;

    RAISE NOTICE 'Aligned business %: INV-2026-000018 -> INV-2026-000017 and linked QT-2026-000001 (counter set to %).',
      v_rec.business_id, COALESCE(v_max_inv_seq, 0);
    END LOOP;
  END;
END;
$$;
