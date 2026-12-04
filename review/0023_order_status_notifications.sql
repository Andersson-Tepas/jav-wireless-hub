-- REVIEW ONLY — DO NOT APPLY AUTOMATICALLY TO SHARED PRODUCTION DB.
-- Optional additive migration to persist transition linkage, idempotency key,
-- attempt count, last error, and acceptance timestamp directly on public.notifications.
-- The application already works without this migration using existing columns.

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS history_id uuid REFERENCES public.order_status_history(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS status_key text,
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS last_error text,
  ADD COLUMN IF NOT EXISTS attempt_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sent_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_history_id_uidx
  ON public.notifications (history_id)
  WHERE history_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS notifications_order_created_idx
  ON public.notifications (order_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.on_order_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _history_id uuid;
BEGIN
  IF tg_op = 'INSERT' OR new.status IS DISTINCT FROM old.status THEN
    IF tg_op = 'UPDATE' THEN
      new.updated_at := now();
    END IF;
    INSERT INTO public.order_status_history(order_id, status, previous_status, changed_by, changed_by_email)
    VALUES (new.id, new.status, CASE WHEN tg_op = 'UPDATE' THEN old.status END, auth.uid(), auth.jwt() ->> 'email')
    RETURNING id INTO _history_id;

    IF tg_op = 'UPDATE' THEN
      IF new.status = 'payment_confirmed' AND new.payment_status = 'pending' THEN
        new.payment_status := 'confirmed';
      END IF;
      INSERT INTO public.notifications(order_id, channel, recipient, message, history_id, status_key, idempotency_key)
      VALUES (
        new.id,
        'email',
        new.email,
        'Tu pedido #' || new.order_number || ': ' || public.status_label(new.status) || '.',
        _history_id,
        new.status,
        'order-status-' || _history_id::text
      );
    END IF;
  ELSIF row(new.*) IS DISTINCT FROM row(old.*) THEN
    new.updated_at := now();
  END IF;
  RETURN new;
END
$function$;