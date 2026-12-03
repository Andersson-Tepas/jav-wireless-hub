CREATE SEQUENCE public.international_quote_ref_seq START 1;

CREATE TABLE public.international_quote_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  allowed_countries text[] NOT NULL DEFAULT '{}',
  margin_percent numeric(5,2) NOT NULL DEFAULT 10 CHECK (margin_percent >= 0 AND margin_percent <= 100),
  stripe_domestic_rate numeric(6,5) NOT NULL DEFAULT 0.029 CHECK (stripe_domestic_rate >= 0 AND stripe_domestic_rate < 0.20),
  stripe_domestic_fixed numeric(8,2) NOT NULL DEFAULT 0.30 CHECK (stripe_domestic_fixed >= 0 AND stripe_domestic_fixed <= 100),
  stripe_international_rate numeric(6,5) NOT NULL DEFAULT 0.044 CHECK (stripe_international_rate >= 0 AND stripe_international_rate < 0.20),
  stripe_international_fixed numeric(8        ,2) NOT NULL DEFAULT 0.30 CHECK (stripe_international_fixed >= 0 AND stripe_international_fixed <= 100),
  paypal_domestic_rate numeric(6,5) NOT NULL DEFAULT 0.0349 CHECK (paypal_domestic_rate >= 0 AND paypal_domestic_rate < 0.20),
  paypal_domestic_fixed numeric(8,2) NOT NULL DEFAULT 0.49 CHECK (paypal_domestic_fixed >= 0 AND paypal_domestic_fixed <= 100),
  paypal_international_rate numeric(6,5) NOT NULL DEFAULT 0.0499 CHECK (paypal_international_rate >= 0 AND paypal_international_rate < 0.20),
  paypal_international_fixed numeric(8,2) NOT NULL DEFAULT 0.49 CHECK (paypal_international_fixed >= 0 AND paypal_international_fixed <= 100),
  conservative_rate numeric(6,5) NOT NULL DEFAULT 0.054 CHECK (conservative_rate >= 0 AND conservative_rate < 0.20),
  conservative_fixed numeric(8,2) NOT NULL DEFAULT 0.49 CHECK (conservative_fixed >= 0 AND conservative_fixed <= 100),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.international_quote_settings TO authenticated;
GRANT ALL ON public.international_quote_settings TO service_role;
ALTER TABLE public.international_quote_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "international quote settings admin read" ON public.international_quote_settings FOR SELECT TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE POLICY "international quote settings admin update" ON public.international_quote_settings FOR UPDATE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'))) WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
INSERT INTO public.international_quote_settings (id) VALUES (true);

CREATE TABLE public.international_shipping_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL DEFAULT ('IQ-' || nextval('public.international_quote_ref_seq')) UNIQUE,
  checkout_key uuid NOT NULL UNIQUE,
  checkout_fingerprint text NOT NULL,
  status text NOT NULL DEFAULT 'review' CHECK (status IN ('review','quoted','expired','cancelled')),
  customer_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  recipient_name text NOT NULL,
  recipient_phone text NOT NULL,
  destination_country text NOT NULL CHECK (destination_country ~ '^[A-Z]{2}$'),
  region text NOT NULL,
  city text NOT NULL,
  postal_code text NOT NULL,
  street_address text NOT NULL,
  address_line2 text,
  notes text,
  merchandise_subtotal numeric(12,2) NOT NULL CHECK (merchandise_subtotal >= 0),
  margin_percent numeric(5,2) NOT NULL CHECK (margin_percent >= 0 AND margin_percent <= 100),
  fulfillment_margin numeric(12,2) CHECK (fulfillment_margin >= 0),
  merchandise_service_total numeric(12,2) CHECK (merchandise_service_total >= 0),
  transport_cost numeric(12,2) CHECK (transport_cost >= 0),
  duties_taxes numeric(12,2) CHECK (duties_taxes >= 0),
  brokerage_insurance numeric(12,2) CHECK (brokerage_insurance >= 0),
  duties_payer text CHECK (duties_payer IN ('DDP','DAP')),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  payment_country text CHECK (payment_country IS NULL OR payment_country ~ '^[A-Z]{2}$'),
  review_checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  admin_notes text,
  quote_expires_at timestamptz,
  final_total numeric(12,2) CHECK (final_total >= 0),
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'quoted') = (finalized_at IS NOT NULL)),
  CHECK (status <> 'quoted' OR (final_total IS NOT NULL AND merchandise_service_total IS NOT NULL AND transport_cost IS NOT NULL AND duties_payer IS NOT NULL AND quote_expires_at IS NOT NULL))
);
GRANT SELECT ON public.international_shipping_quotes TO authenticated;
GRANT ALL ON public.international_shipping_quotes TO service_role;
ALTER TABLE public.international_shipping_quotes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "international quotes admin read" ON public.international_shipping_quotes FOR SELECT TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX international_quotes_created_idx ON public.international_shipping_quotes (created_at DESC);
CREATE INDEX international_quotes_email_idx ON public.international_shipping_quotes (email, created_at DESC);

CREATE TABLE public.international_shipping_quote_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL REFERENCES public.international_shipping_quotes(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  name text NOT NULL,
  category_id text NOT NULL,
  image text,
  color_snapshot text,
  storage_snapshot text,
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 10000),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  stock_at_request integer NOT NULL CHECK (stock_at_request >= 0),
  UNIQUE (quote_id, product_id, variant_id)
);
GRANT SELECT ON public.international_shipping_quote_items TO authenticated;
GRANT ALL ON public.international_shipping_quote_items TO service_role;
ALTER TABLE public.international_shipping_quote_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "international quote items admin read" ON public.international_shipping_quote_items FOR SELECT TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE INDEX international_quote_items_quote_idx ON public.international_shipping_quote_items (quote_id);
CREATE INDEX international_quote_items_product_idx ON public.international_shipping_quote_items (product_id);
CREATE INDEX international_quote_items_variant_idx ON public.international_shipping_quote_items (variant_id);

CREATE TABLE public.international_quote_rate_limits (
  rate_key text NOT NULL,
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  PRIMARY KEY (rate_key, window_start)
);
GRANT ALL ON public.international_quote_rate_limits TO service_role;
ALTER TABLE public.international_quote_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.validate_international_quote_settings()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c text;
BEGIN
  FOREACH c IN ARRAY new.allowed_countries LOOP
    IF c !~ '^[A-Z]{2}$' THEN RAISE EXCEPTION 'Countries must be uppercase ISO 3166-1 alpha-2 codes'; END IF;
  END LOOP;
  new.updated_at = now();
  RETURN new;
END;
$$;
CREATE TRIGGER international_quote_settings_validate BEFORE INSERT OR UPDATE ON public.international_quote_settings FOR EACH ROW EXECUTE FUNCTION public.validate_international_quote_settings();

CREATE FUNCTION public.validate_international_quote_expiry()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF new.status = 'quoted' AND (new.quote_expires_at IS NULL OR new.quote_expires_at <= now() OR new.quote_expires_at > now() + interval '31 days') THEN
    RAISE EXCEPTION 'Quote expiry must be between now and 31 days';
  END IF;
  new.updated_at = now();
  RETURN new;
END;
$$;
CREATE TRIGGER international_quote_expiry_validate BEFORE INSERT OR UPDATE ON public.international_shipping_quotes FOR EACH ROW EXECUTE FUNCTION public.validate_international_quote_expiry();

CREATE FUNCTION public.submit_international_quote(_input jsonb, _fingerprint text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  existing public.international_shipping_quotes%rowtype;
  q public.international_shipping_quotes%rowtype;
  cfg public.international_quote_settings%rowtype;
  p public.products%rowtype;
  v public.product_variants%rowtype;
  raw jsonb;
  line record;
  normalized jsonb;
  subtotal numeric(12,2) := 0;
  unit numeric(12,2);
  available_stock integer;
  attempts integer;
  email_key text := lower(trim(_input->>'email'));
  country text := upper(trim(_input->>'destination_country'));
BEGIN
  IF _fingerprint !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid quote fingerprint'; END IF;
  SELECT * INTO existing FROM public.international_shipping_quotes WHERE checkout_key = (_input->>'checkout_key')::uuid;
  IF found THEN
    IF existing.checkout_fingerprint <> _fingerprint THEN RAISE EXCEPTION 'Checkout key was already used with different details'; END IF;
    RETURN jsonb_build_object('id', existing.id, 'reference', existing.reference, 'status', existing.status, 'reused', true, 'merchandise_subtotal', existing.merchandise_subtotal);
  END IF;

  INSERT INTO public.international_quote_rate_limits AS rl (rate_key, window_start, request_count)
  VALUES (email_key, date_trunc('hour', now()), 1)
  ON CONFLICT (rate_key, window_start) DO UPDATE SET request_count = rl.request_count + 1
  RETURNING request_count INTO attempts;
  IF attempts > 5 THEN RAISE EXCEPTION 'Too many quote requests. Please try again later.'; END IF;

  SELECT * INTO cfg FROM public.international_quote_settings WHERE id = true FOR SHARE;
  IF cfg.id IS NULL OR NOT country = ANY(cfg.allowed_countries) THEN RAISE EXCEPTION 'This destination is not currently enabled for quote requests'; END IF;
  IF jsonb_array_length(_input->'items') < 1 OR jsonb_array_length(_input->'items') > 50 THEN RAISE EXCEPTION 'Quote must contain between 1 and 50 lines'; END IF;

  WITH source AS (
    SELECT (x->>'id')::uuid AS product_id, NULLIF(x->>'variant_id','')::uuid AS variant_id, (x->>'quantity')::integer AS quantity
    FROM jsonb_array_elements(_input->'items') x
  ), grouped AS (
    SELECT product_id, variant_id, sum(quantity)::integer AS quantity FROM source GROUP BY product_id, variant_id
  )
  SELECT jsonb_agg(jsonb_build_object('id',product_id,'variant_id',variant_id,'quantity',quantity)) INTO normalized FROM grouped;

  PERFORM p.id FROM public.products p WHERE p.id IN (SELECT (x->>'id')::uuid FROM jsonb_array_elements(normalized) x) ORDER BY p.id FOR UPDATE;

  INSERT INTO public.international_shipping_quotes (
    checkout_key, checkout_fingerprint, customer_name, email, phone,
    recipient_name, recipient_phone, destination_country, region, city, postal_code,
    street_address, address_line2, notes, merchandise_subtotal, margin_percent
  ) VALUES (
    (_input->>'checkout_key')::uuid, _fingerprint, trim(_input->>'customer_name'), email_key, trim(_input->>'phone'),
    trim(_input->>'recipient_name'), trim(_input->>'recipient_phone'), country, trim(_input->>'region'), trim(_input->>'city'), trim(_input->>'postal_code'),
    trim(_input->>'street_address'), NULLIF(trim(_input->>'address_line2'),''), NULLIF(trim(_input->>'notes'),''), 0, cfg.margin_percent
  ) RETURNING * INTO q;

  FOR line IN SELECT (x->>'id')::uuid AS product_id, NULLIF(x->>'variant_id','')::uuid AS variant_id, (x->>'quantity')::integer AS quantity FROM jsonb_array_elements(normalized) x LOOP
    SELECT * INTO p FROM public.products WHERE id = line.product_id;
    IF p.id IS NULL OR NOT p.active OR p.archived_at IS NOT NULL THEN RAISE EXCEPTION 'A product is no longer available'; END IF;
    IF p.color_variants_enabled OR p.storage_variants_enabled THEN
      IF line.variant_id IS NULL THEN RAISE EXCEPTION 'Select a valid variant for every product'; END IF;
      SELECT * INTO v FROM public.product_variants WHERE id = line.variant_id AND product_id = p.id;
      IF v.id IS NULL OR NOT v.active THEN RAISE EXCEPTION 'A selected variant is no longer available'; END IF;
      available_stock := v.stock;
      unit := COALESCE(v.price_override, p.price);
    ELSE
      IF line.variant_id IS NOT NULL THEN RAISE EXCEPTION 'Invalid variant selection'; END IF;
      v := NULL;
      available_stock := p.stock;
      unit := p.price;
    END IF;
    IF line.quantity < 1 OR line.quantity > 10000 OR line.quantity > available_stock THEN RAISE EXCEPTION 'Insufficient current stock for a quote item'; END IF;
    INSERT INTO public.international_shipping_quote_items (quote_id,product_id,variant_id,name,category_id,image,color_snapshot,storage_snapshot,quantity,unit_price,stock_at_request)
    VALUES (q.id,p.id,line.variant_id,p.name,p.category_id,COALESCE(v.image,p.image),v.color_name,v.storage,line.quantity,unit,available_stock);
    subtotal := subtotal + round(unit * line.quantity, 2);
  END LOOP;

  UPDATE public.international_shipping_quotes SET merchandise_subtotal = subtotal WHERE id = q.id RETURNING * INTO q;
  RETURN jsonb_build_object('id',q.id,'reference',q.reference,'status',q.status,'reused',false,'merchandise_subtotal',q.merchandise_subtotal);
END;
$$;
REVOKE ALL ON FUNCTION public.submit_international_quote(jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_international_quote(jsonb,text) TO service_role;

CREATE FUNCTION public.preview_international_quote(_quote_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  q public.international_shipping_quotes%rowtype;
  item public.international_shipping_quote_items%rowtype;
  p public.products%rowtype;
  v public.product_variants%rowtype;
  lines jsonb := '[]'::jsonb;
  subtotal numeric(12,2) := 0;
  unit numeric(12,2);
  available_stock integer;
  line_available boolean;
  all_available boolean := true;
  service_total numeric(12,2);
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO q FROM public.international_shipping_quotes WHERE id = _quote_id;
  IF q.id IS NULL THEN RAISE EXCEPTION 'Quote not found'; END IF;
  FOR item IN SELECT * FROM public.international_shipping_quote_items WHERE quote_id = q.id ORDER BY id LOOP
    SELECT * INTO p FROM public.products WHERE id = item.product_id;
    line_available := p.id IS NOT NULL AND p.active AND p.archived_at IS NULL;
    available_stock := 0;
    unit := item.unit_price;
    IF p.id IS NOT NULL THEN
      IF p.color_variants_enabled OR p.storage_variants_enabled THEN
        SELECT * INTO v FROM public.product_variants WHERE id = item.variant_id AND product_id = p.id;
        line_available := line_available AND v.id IS NOT NULL AND v.active;
        IF v.id IS NOT NULL THEN available_stock := v.stock; unit := COALESCE(v.price_override,p.price); END IF;
      ELSE
        line_available := line_available AND item.variant_id IS NULL;
        available_stock := p.stock;
        unit := p.price;
      END IF;
    END IF;
    line_available := line_available AND available_stock >= item.quantity;
    all_available := all_available AND line_available;
    subtotal := subtotal + round(unit * item.quantity,2);
    lines := lines || jsonb_build_array(jsonb_build_object('item_id',item.id,'product_id',item.product_id,'variant_id',item.variant_id,'name',item.name,'quantity',item.quantity,'unit_price',unit,'current_stock',available_stock,'available',line_available));
  END LOOP;
  service_total := round(subtotal * (1 + q.margin_percent / 100),2);
  RETURN jsonb_build_object('quote_id',q.id,'available',all_available,'merchandise_subtotal',subtotal,'margin_percent',q.margin_percent,'fulfillment_margin',service_total-subtotal,'merchandise_service_total',service_total,'items',lines);
END;
$$;
REVOKE ALL ON FUNCTION public.preview_international_quote(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_international_quote(uuid) TO authenticated, service_role;

CREATE FUNCTION public.review_international_quote(_quote_id uuid, _input jsonb, _finalize boolean, _expected_subtotal numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  q public.international_shipping_quotes%rowtype;
  cfg public.international_quote_settings%rowtype;
  preview jsonb;
  transport numeric(12,2) := NULLIF(_input->>'transport_cost','')::numeric;
  duties numeric(12,2) := NULLIF(_input->>'duties_taxes','')::numeric;
  brokerage numeric(12,2) := NULLIF(_input->>'brokerage_insurance','')::numeric;
  expiry timestamptz := NULLIF(_input->>'quote_expires_at','')::timestamptz;
  payer text := NULLIF(_input->>'duties_payer','');
  subtotal numeric(12,2);
  service_total numeric(12,2);
  total numeric(12,2);
BEGIN
  IF NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO q FROM public.international_shipping_quotes WHERE id = _quote_id FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'Quote not found'; END IF;
  IF q.status <> 'review' THEN RAISE EXCEPTION 'Only draft quotes can be edited'; END IF;
  IF payer IS NOT NULL AND payer NOT IN ('DDP','DAP') THEN RAISE EXCEPTION 'Duties payer must be DDP or DAP'; END IF;
  IF transport < 0 OR duties < 0 OR brokerage < 0 THEN RAISE EXCEPTION 'Costs cannot be negative'; END IF;
  SELECT * INTO cfg FROM public.international_quote_settings WHERE id = true;
  IF NOT q.destination_country = ANY(cfg.allowed_countries) THEN RAISE EXCEPTION 'Destination is no longer enabled'; END IF;

  UPDATE public.international_shipping_quotes SET
    transport_cost = transport,
    duties_taxes = duties,
    brokerage_insurance = brokerage,
    duties_payer = payer,
    payment_country = NULLIF(upper(_input->>'payment_country'),''),
    quote_expires_at = expiry,
    review_checklist = COALESCE(_input->'review_checklist','{}'::jsonb),
    admin_notes = NULLIF(trim(_input->>'admin_notes'),'')
  WHERE id = q.id RETURNING * INTO q;

  IF _finalize THEN
    IF NOT COALESCE((q.review_checklist->>'sanctions_export')::boolean,false)
      OR NOT COALESCE((q.review_checklist->>'carrier_restrictions')::boolean,false)
      OR NOT COALESCE((q.review_checklist->>'restricted_goods')::boolean,false)
      OR NOT COALESCE((q.review_checklist->>'destination_review')::boolean,false) THEN
      RAISE EXCEPTION 'Complete all destination, export, carrier, and restricted-goods reviews';
    END IF;
    IF transport IS NULL THEN RAISE EXCEPTION 'Enter the verified carrier transport quote'; END IF;
    IF payer IS NULL THEN RAISE EXCEPTION 'Select DDP or DAP'; END IF;
    IF payer = 'DDP' AND duties IS NULL THEN RAISE EXCEPTION 'DDP requires actual duties and taxes'; END IF;
    IF expiry IS NULL THEN RAISE EXCEPTION 'Set a quote expiry'; END IF;
    preview := public.preview_international_quote(q.id);
    IF NOT COALESCE((preview->>'available')::boolean,false) THEN RAISE EXCEPTION 'A product or variant is unavailable or has insufficient stock'; END IF;
    subtotal := (preview->>'merchandise_subtotal')::numeric;
    IF _expected_subtotal IS NULL OR round(_expected_subtotal,2) <> subtotal THEN RAISE EXCEPTION 'Product prices changed. Refresh and review the quote before finalizing.'; END IF;
    service_total := (preview->>'merchandise_service_total')::numeric;
    total := round(service_total + transport + COALESCE(brokerage,0) + CASE WHEN payer = 'DDP' THEN COALESCE(duties,0) ELSE 0 END,2);
    UPDATE public.international_shipping_quotes SET
      merchandise_subtotal = subtotal,
      fulfillment_margin = service_total - subtotal,
      merchandise_service_total = service_total,
      final_total = total,
      status = 'quoted',
      finalized_at = now()
    WHERE id = q.id RETURNING * INTO q;
  END IF;

  RETURN jsonb_build_object('quote',(SELECT row_to_json(x) FROM (SELECT * FROM public.international_shipping_quotes WHERE id=q.id) x),'items',(SELECT COALESCE(jsonb_agg(row_to_json(i) ORDER BY i.id),'[]'::jsonb) FROM public.international_shipping_quote_items i WHERE i.quote_id=q.id));
END;
$$;
REVOKE ALL ON FUNCTION public.review_international_quote(uuid,jsonb,boolean,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_international_quote(uuid,jsonb,boolean,numeric) TO authenticated, service_role;