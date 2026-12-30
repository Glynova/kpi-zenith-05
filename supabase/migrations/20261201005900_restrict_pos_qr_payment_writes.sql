REVOKE ALL ON public.pos_qrph_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.pos_qrph_payments TO authenticated;
GRANT ALL ON public.pos_qrph_payments TO service_role;