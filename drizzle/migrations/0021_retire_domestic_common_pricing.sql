CREATE OR REPLACE FUNCTION public.commercial_unit_price(_base numeric)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _base;
$$;

COMMENT ON FUNCTION public.commercial_unit_price(numeric) IS 'Domestic merchandise price passthrough. Legacy processor gross-up is retired; original product/variant prices are authoritative.';

CREATE OR REPLACE FUNCTION public.public_commercial_pricing()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'enabled', false,
    'stripe_rate', stripe_domestic_rate,
    'stripe_fixed', stripe_domestic_fixed,
    'paypal_rate', paypal_domestic_rate,
    'paypal_fixed', paypal_domestic_fixed
  )
  FROM public.international_quote_settings
  WHERE id = true;
$$;

COMMENT ON COLUMN public.international_quote_settings.domestic_common_pricing_enabled IS 'DEPRECATED: retained for historical compatibility only; ignored for all new domestic catalog, cart, quote and order pricing.';