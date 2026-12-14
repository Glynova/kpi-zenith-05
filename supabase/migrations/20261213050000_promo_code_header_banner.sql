-- Add header banner visibility flag to platform promo codes.
-- At most one active promo is shown on the public landing page header banner
-- (enforced by admin server mutations when toggling show_in_banner = true).

ALTER TABLE public.promo_codes
  ADD COLUMN IF NOT EXISTS show_in_banner boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_promo_codes_header_banner
  ON public.promo_codes (show_in_banner, active)
  WHERE show_in_banner = true AND active = true;
