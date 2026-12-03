DO $do$
DECLARE
  original text;
  updated text;
BEGIN
  SELECT pg_get_functiondef('public.submit_international_quote(jsonb,text)'::regprocedure) INTO original;
  updated := replace(
    original,
    $needle$PERFORM p.id FROM public.products p WHERE p.id IN (SELECT (x->>'id')::uuid FROM jsonb_array_elements(normalized) x) ORDER BY p.id FOR UPDATE;$needle$,
    $replacement$PERFORM lock_product.id FROM public.products lock_product WHERE lock_product.id IN (SELECT (x->>'id')::uuid FROM jsonb_array_elements(normalized) x) ORDER BY lock_product.id FOR UPDATE;$replacement$
  );
  IF updated = original THEN RAISE EXCEPTION 'Expected product lock statement was not found'; END IF;
  EXECUTE updated;
END;
$do$;
REVOKE ALL ON FUNCTION public.submit_international_quote(jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_international_quote(jsonb,text) TO service_role;