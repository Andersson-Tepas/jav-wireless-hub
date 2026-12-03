DO $do$
DECLARE
  original text;
  updated text;
BEGIN
  SELECT pg_get_functiondef('public.submit_international_quote(jsonb,text)'::regprocedure) INTO original;
  updated := replace(
    original,
    $needle$  ) RETURNING * INTO q;

  FOR line IN SELECT$needle$,
    $replacement$  ) ON CONFLICT (checkout_key) DO NOTHING RETURNING * INTO q;
  IF q.id IS NULL THEN
    SELECT * INTO existing FROM public.international_shipping_quotes WHERE checkout_key = (_input->>'checkout_key')::uuid;
    IF existing.checkout_fingerprint <> _fingerprint THEN RAISE EXCEPTION 'Checkout key was already used with different details'; END IF;
    RETURN jsonb_build_object('id', existing.id, 'reference', existing.reference, 'status', existing.status, 'reused', true, 'merchandise_subtotal', existing.merchandise_subtotal);
  END IF;

  FOR line IN SELECT$replacement$
  );
  IF updated = original THEN RAISE EXCEPTION 'Expected quote insert statement was not found'; END IF;
  EXECUTE updated;
END;
$do$;
REVOKE ALL ON FUNCTION public.submit_international_quote(jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_international_quote(jsonb,text) TO service_role;