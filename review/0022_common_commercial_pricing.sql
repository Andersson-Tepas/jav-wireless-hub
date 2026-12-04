-- REVIEW ONLY: this file is intentionally outside migration history and has not been applied.
-- Activation replaces only the pricing function; it does not update products, variants, settings, orders, or payment attempts.
CREATE OR REPLACE FUNCTION public.commercial_unit_price(_base numeric)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  stripe_target numeric;
  paypal_target numeric;
BEGIN
  IF _base IS NULL OR _base < 0 OR _base <> round(_base, 2) THEN
    RAISE EXCEPTION 'Invalid USD base price';
  END IF;

  -- Official U.S. standard references: Stripe 2.9% + $0.30; PayPal Checkout 3.49% + $0.49.
  -- Choose the larger single common selling price. Never add the two targets together.
  stripe_target := ceil((_base + 0.30) * 100 / (1 - 0.029)) / 100;
  paypal_target := ceil((_base + 0.49) * 100 / (1 - 0.0349)) / 100;
  WHILE stripe_target - (round(stripe_target * 100 * 0.029) / 100 + 0.30) < _base LOOP
    stripe_target := stripe_target + 0.01;
  END LOOP;
  WHILE paypal_target - (round(paypal_target * 100 * 0.0349) / 100 + 0.49) < _base LOOP
    paypal_target := paypal_target + 0.01;
  END LOOP;
  RETURN greatest(stripe_target, paypal_target);
END;
$$;

REVOKE ALL ON FUNCTION public.commercial_unit_price(numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commercial_unit_price(numeric) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.commercial_unit_price(numeric) IS 'Single common domestic selling price: maximum of Stripe/PayPal standard gross-up targets, calculated independently per merchandise unit. Stored base prices and the legacy enablement setting are not read or changed; not a tax, surcharge, handling fee, or actual settlement fee.';
