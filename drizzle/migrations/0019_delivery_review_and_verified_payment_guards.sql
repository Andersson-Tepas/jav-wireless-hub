CREATE FUNCTION public.validate_delivery_review() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF NEW.quote_scope='domestic' AND (NEW.destination_country<>'US' OR NEW.margin_percent<>0) THEN RAISE EXCEPTION 'Domestic delivery requires US and zero international markup'; END IF;
 IF NEW.status='quoted' AND OLD.status='review' THEN
  IF NOT NEW.complete_price_reviewed OR NEW.sales_tax IS NULL OR NEW.insurance_cost IS NULL OR NEW.carrier IS NULL OR NEW.carrier_service IS NULL OR NEW.measured_package IS NULL THEN RAISE EXCEPTION 'Complete price, taxes, insurance, carrier and measured package are required'; END IF;
  IF NOT COALESCE((NEW.measured_package->>'weight_unit') IN ('lb','kg'),false) OR NOT COALESCE((NEW.measured_package->>'dimension_unit') IN ('in','cm'),false) THEN RAISE EXCEPTION 'Invalid package measurement units'; END IF;
  IF NOT COALESCE((NEW.measured_package->>'weight')::numeric>0,false) OR NOT COALESCE((NEW.measured_package->>'length')::numeric>0,false) OR NOT COALESCE((NEW.measured_package->>'width')::numeric>0,false) OR NOT COALESCE((NEW.measured_package->>'height')::numeric>0,false) OR NOT COALESCE((NEW.measured_package->>'billable_weight')::numeric>0,false) THEN RAISE EXCEPTION 'Confirm measured dimensions and actual/billable weight'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validate_delivery_review() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER delivery_review_guard BEFORE UPDATE ON public.international_shipping_quotes FOR EACH ROW EXECUTE FUNCTION public.validate_delivery_review();

CREATE FUNCTION public.guard_provider_payment_proof() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF current_user NOT IN ('postgres','service_role','supabase_admin') AND (NEW.provider_payment_verified IS DISTINCT FROM OLD.provider_payment_verified OR NEW.provider_currency IS DISTINCT FROM OLD.provider_currency OR NEW.provider_actual_fee IS DISTINCT FROM OLD.provider_actual_fee OR NEW.provider_fee_currency IS DISTINCT FROM OLD.provider_fee_currency OR NEW.paid_email_sent_at IS DISTINCT FROM OLD.paid_email_sent_at) THEN RAISE EXCEPTION 'Provider payment proof is server-only'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_provider_payment_proof() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER order_provider_proof_guard BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_provider_payment_proof();
CREATE FUNCTION public.verify_provider_order_payment(_order_id uuid,_method text,_reference text,_amount_minor bigint,_currency text,_fee numeric DEFAULT NULL) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o public.orders%rowtype;
BEGIN
 SELECT * INTO o FROM public.orders WHERE id=_order_id FOR UPDATE;
 IF o.id IS NULL OR _method NOT IN ('card','paypal') OR o.payment_method<>_method OR upper(_currency)<>'USD' OR _amount_minor <> round(o.total*100)::bigint OR _reference IS NULL OR length(_reference)=0 THEN RAISE EXCEPTION 'Payment amount, currency or method mismatch'; END IF;
 IF o.status='cancelled' OR o.payment_status='rejected' THEN RAISE EXCEPTION 'Order is not eligible for payment confirmation'; END IF;
 IF o.provider_payment_verified THEN RETURN true; END IF;
 UPDATE public.orders SET payment_status='confirmed',status=CASE WHEN status IN ('payment_pending','received') THEN 'payment_confirmed' ELSE status END,payment_reference=_reference,provider_payment_verified=true,provider_currency='USD',provider_actual_fee=_fee,provider_fee_currency=CASE WHEN _fee IS NOT NULL THEN 'USD' ELSE NULL END WHERE id=o.id;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.verify_provider_order_payment(uuid,text,text,bigint,text,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.verify_provider_order_payment(uuid,text,text,bigint,text,numeric) TO service_role;
DO $$ DECLARE d text; BEGIN
 d:=pg_get_functiondef('public.submit_international_quote(jsonb,text)'::regprocedure);
 d:=replace(d,'subtotal := subtotal + round(unit * line.quantity, 2);','IF _input->>''quote_scope'' = ''domestic'' THEN unit:=public.commercial_unit_price(unit); UPDATE public.international_shipping_quote_items SET unit_price=unit WHERE quote_id=q.id AND product_id=p.id AND variant_id IS NOT DISTINCT FROM line.variant_id; END IF; subtotal := subtotal + round(unit * line.quantity, 2);');
 EXECUTE d;
END $$;