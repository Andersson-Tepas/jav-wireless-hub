ALTER TABLE public.international_shipping_quotes DROP CONSTRAINT international_shipping_quotes_check;
ALTER TABLE public.international_shipping_quotes ADD CONSTRAINT international_quote_finalization_lifecycle CHECK ((status = 'review' AND finalized_at IS NULL) OR (status = 'quoted' AND finalized_at IS NOT NULL) OR status IN ('expired','cancelled'));

CREATE OR REPLACE FUNCTION public.update_international_quote_margin(_quote_id uuid, _margin_percent numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.international_shipping_quotes%rowtype;
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _margin_percent IS NULL OR _margin_percent < 0 OR _margin_percent > 100 OR round(_margin_percent,2) <> _margin_percent THEN RAISE EXCEPTION 'Margin must be between 0 and 100 with at most 2 decimals'; END IF;
  SELECT * INTO q FROM public.international_shipping_quotes WHERE id=_quote_id FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'Quote not found'; END IF;
  IF q.status <> 'review' THEN RAISE EXCEPTION 'Only draft quotes can be edited'; END IF;
  UPDATE public.international_shipping_quotes SET margin_percent=_margin_percent, fulfillment_margin=NULL, merchandise_service_total=NULL, final_total=NULL WHERE id=q.id;
END;
$$;
REVOKE ALL ON FUNCTION public.update_international_quote_margin(uuid,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_international_quote_margin(uuid,numeric) TO authenticated, service_role;