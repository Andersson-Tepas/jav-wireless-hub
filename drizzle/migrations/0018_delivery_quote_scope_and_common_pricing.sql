ALTER TABLE public.international_quote_settings ALTER COLUMN margin_percent SET DEFAULT 20;
UPDATE public.international_quote_settings SET margin_percent=20 WHERE margin_percent=10;
ALTER TABLE public.international_quote_settings ADD COLUMN domestic_common_pricing_enabled boolean NOT NULL DEFAULT false, ADD COLUMN stripe_fx_rate numeric(6,5) NOT NULL DEFAULT 0.01 CHECK(stripe_fx_rate>=0 AND stripe_fx_rate<0.2);
ALTER TABLE public.international_shipping_quotes ADD COLUMN quote_scope text NOT NULL DEFAULT 'international' CHECK(quote_scope IN ('domestic','international')), ADD COLUMN customer_package jsonb, ADD COLUMN measured_package jsonb, ADD COLUMN carrier text, ADD COLUMN carrier_service text, ADD COLUMN tracking_number text, ADD COLUMN insurance_cost numeric(12,2) CHECK(insurance_cost>=0), ADD COLUMN sales_tax numeric(12,2) CHECK(sales_tax>=0), ADD COLUMN complete_price_reviewed boolean NOT NULL DEFAULT false;
ALTER TABLE public.orders ADD COLUMN provider_payment_verified boolean NOT NULL DEFAULT false, ADD COLUMN provider_currency text, ADD COLUMN provider_actual_fee numeric(12,2) CHECK(provider_actual_fee>=0), ADD COLUMN provider_fee_currency text, ADD COLUMN paid_email_sent_at timestamptz;

CREATE FUNCTION public.common_price_preview(_target numeric,_international boolean DEFAULT false) RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.international_quote_settings%rowtype; a numeric; b numeric;
BEGIN
 IF _target IS NULL OR _target<0 OR _target<>round(_target,2) THEN RAISE EXCEPTION 'Invalid USD target'; END IF;
 SELECT * INTO c FROM public.international_quote_settings WHERE id=true;
 a:=ceil((_target+CASE WHEN _international THEN c.stripe_international_fixed ELSE c.stripe_domestic_fixed END)*100/(1-CASE WHEN _international THEN c.stripe_international_rate ELSE c.stripe_domestic_rate END))/100;
 b:=ceil((_target+CASE WHEN _international THEN c.paypal_international_fixed ELSE c.paypal_domestic_fixed END)*100/(1-CASE WHEN _international THEN c.paypal_international_rate ELSE c.paypal_domestic_rate END))/100;
 RETURN greatest(a,b);
END $$;
REVOKE ALL ON FUNCTION public.common_price_preview(numeric,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.common_price_preview(numeric,boolean) TO authenticated,service_role;
CREATE FUNCTION public.commercial_unit_price(_base numeric) RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF (SELECT domestic_common_pricing_enabled FROM public.international_quote_settings WHERE id=true) THEN RETURN public.common_price_preview(round(_base,2),false); END IF;
 RETURN _base;
END $$;
REVOKE ALL ON FUNCTION public.commercial_unit_price(numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commercial_unit_price(numeric) TO anon,authenticated,service_role;
CREATE FUNCTION public.public_commercial_pricing() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT jsonb_build_object('enabled',domestic_common_pricing_enabled,'stripe_rate',stripe_domestic_rate,'stripe_fixed',stripe_domestic_fixed,'paypal_rate',paypal_domestic_rate,'paypal_fixed',paypal_domestic_fixed) FROM public.international_quote_settings WHERE id=true $$;
REVOKE ALL ON FUNCTION public.public_commercial_pricing() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_commercial_pricing() TO anon,authenticated,service_role;

DO $$ DECLARE d text; BEGIN
 d:=pg_get_functiondef('public.create_order_atomic(jsonb)'::regprocedure);
 d:=replace(d,'unit_price := coalesce(v.price_override, p.price)::numeric(10,2);','unit_price := public.commercial_unit_price(coalesce(v.price_override, p.price))::numeric(10,2);');
 d:=replace(d,'unit_price := p.price::numeric(10,2);','unit_price := public.commercial_unit_price(p.price)::numeric(10,2);');
 d:=replace(d,'BEGIN', E'BEGIN\n IF _input->>''delivery_method'' = ''shipping'' THEN RAISE EXCEPTION ''Delivery requires an approved quote; choose pickup or request a delivery quote''; END IF;');
 EXECUTE d;
 d:=pg_get_functiondef('public.submit_international_quote(jsonb,text)'::regprocedure);
 d:=replace(d,'IF cfg.id IS NULL OR NOT country = ANY(cfg.allowed_countries) THEN', 'IF cfg.id IS NULL OR (COALESCE(_input->>''quote_scope'',''international'') = ''domestic'' AND country <> ''US'') OR (COALESCE(_input->>''quote_scope'',''international'') = ''international'' AND NOT country = ANY(cfg.allowed_countries)) THEN');
 d:=replace(d,'0, cfg.margin_percent','0, CASE WHEN _input->>''quote_scope'' = ''domestic'' THEN 0 ELSE cfg.margin_percent END');
 d:=replace(d,'UPDATE public.international_shipping_quotes SET merchandise_subtotal = subtotal', 'UPDATE public.international_shipping_quotes SET quote_scope = COALESCE(_input->>''quote_scope'',''international''), customer_package = _input->''package_details'', merchandise_subtotal = subtotal');
 EXECUTE d;
 d:=pg_get_functiondef('public.preview_international_quote(uuid)'::regprocedure);
 d:=replace(d,'service_total := round(subtotal * (1 + q.margin_percent / 100),2);','IF q.quote_scope = ''domestic'' THEN subtotal := 0; FOR item IN SELECT * FROM public.international_shipping_quote_items WHERE quote_id=q.id LOOP SELECT * INTO p FROM public.products WHERE id=item.product_id; SELECT * INTO v FROM public.product_variants WHERE id=item.variant_id; subtotal:=subtotal+public.commercial_unit_price(COALESCE(v.price_override,p.price,item.unit_price))*item.quantity; END LOOP; END IF; service_total := round(subtotal * (1 + CASE WHEN q.quote_scope=''international'' THEN q.margin_percent ELSE 0 END / 100),2);');
 EXECUTE d;
 d:=pg_get_functiondef('public.review_international_quote(uuid,jsonb,boolean,numeric)'::regprocedure);
 d:=replace(d,'IF NOT q.destination_country = ANY(cfg.allowed_countries) THEN', 'IF q.quote_scope = ''international'' AND NOT q.destination_country = ANY(cfg.allowed_countries) THEN');
 d:=replace(d,'IF _finalize THEN', 'IF _finalize THEN IF NOT q.complete_price_reviewed OR q.sales_tax IS NULL OR q.insurance_cost IS NULL THEN RAISE EXCEPTION ''Review the complete customer price, taxes and insurance first''; END IF; IF q.quote_scope=''domestic'' AND (q.margin_percent<>0 OR q.destination_country<>''US'' OR payer<>''DDP'' OR duties IS DISTINCT FROM 0::numeric) THEN RAISE EXCEPTION ''Domestic quotes require US, zero international markup/duties, and included charges''; END IF;');
 d:=replace(d,'total := round(service_total + transport + COALESCE(brokerage,0) + CASE WHEN payer = ''DDP'' THEN COALESCE(duties,0) ELSE 0 END,2);','total := round(service_total + transport + COALESCE(brokerage,0) + q.insurance_cost + q.sales_tax + CASE WHEN payer = ''DDP'' THEN COALESCE(duties,0) ELSE 0 END,2); IF q.quote_scope=''international'' THEN total:=public.common_price_preview(total,true); END IF;');
 EXECUTE d;
END $$;
CREATE FUNCTION public.save_delivery_quote_details(_quote_id uuid,_details jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE q public.international_shipping_quotes%rowtype;
BEGIN
 IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
 SELECT * INTO q FROM public.international_shipping_quotes WHERE id=_quote_id FOR UPDATE;
 IF q.id IS NULL OR q.status<>'review' THEN RAISE EXCEPTION 'Only draft quotes can be edited'; END IF;
 UPDATE public.international_shipping_quotes SET measured_package=_details->'measured_package',carrier=nullif(_details->>'carrier',''),carrier_service=nullif(_details->>'carrier_service',''), tracking_number=nullif(_details->>'tracking_number',''),insurance_cost=nullif(_details->>'insurance_cost','')::numeric,sales_tax=nullif(_details->>'sales_tax','')::numeric,complete_price_reviewed=coalesce((_details->>'complete_price_reviewed')::boolean,false) WHERE id=q.id;
END $$;
REVOKE ALL ON FUNCTION public.save_delivery_quote_details(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_delivery_quote_details(uuid,jsonb) TO authenticated,service_role;
COMMENT ON COLUMN public.international_shipping_quotes.margin_percent IS 'Commercial merchandise markup percentage, international only; legacy name retained.';
COMMENT ON COLUMN public.orders.provider_payment_verified IS 'Set only after authenticated provider event and exact amount/currency verification; not inferred from order status.';