-- Ordered copy of drizzle/migrations/0059_restrict_pos_qr_payment_writes.sql
-- Part of reconstructed Daraven migration suite for pjbnnblwmwnijfhgqyeq

REVOKE ALL ON public.pos_qrph_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.pos_qrph_payments TO authenticated;
GRANT ALL ON public.pos_qrph_payments TO service_role;