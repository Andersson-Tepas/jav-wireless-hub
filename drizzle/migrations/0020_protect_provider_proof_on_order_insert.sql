CREATE OR REPLACE FUNCTION public.guard_provider_payment_proof() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF current_user NOT IN ('postgres','service_role','supabase_admin') THEN
  IF TG_OP='INSERT' THEN
   IF NEW.provider_payment_verified OR NEW.provider_currency IS NOT NULL OR NEW.provider_actual_fee IS NOT NULL OR NEW.provider_fee_currency IS NOT NULL OR NEW.paid_email_sent_at IS NOT NULL THEN RAISE EXCEPTION 'Provider payment proof is server-only'; END IF;
  ELSIF NEW.provider_payment_verified IS DISTINCT FROM OLD.provider_payment_verified OR NEW.provider_currency IS DISTINCT FROM OLD.provider_currency OR NEW.provider_actual_fee IS DISTINCT FROM OLD.provider_actual_fee OR NEW.provider_fee_currency IS DISTINCT FROM OLD.provider_fee_currency OR NEW.paid_email_sent_at IS DISTINCT FROM OLD.paid_email_sent_at THEN
   RAISE EXCEPTION 'Provider payment proof is server-only';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_provider_payment_proof() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER order_provider_proof_insert_guard BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_provider_payment_proof();