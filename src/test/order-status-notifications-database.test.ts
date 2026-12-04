// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dbUrl = process.env["VARIANT_TEST_DATABASE_URL"] ?? "";
const isLocalIsolated = /^postgres(ql)?:\/\/[^@]+@(127\.0\.0\.1|localhost)(:\d+)?\//.test(dbUrl);
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe.skipIf(!isLocalIsolated)("order status notifications review migration (isolated local Postgres)", () => {
  let db: ReturnType<typeof postgres>;

  beforeAll(async () => {
    db = postgres(dbUrl, { max: 1 });
    await db.unsafe(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '00000000-0000-0000-0000-000000000001'::uuid $$;
      CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{"email":"admin@javwireless.app"}'::jsonb $$;
      CREATE TABLE public.orders (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_number text NOT NULL,
        email text NOT NULL,
        status text NOT NULL DEFAULT 'received',
        payment_status text NOT NULL DEFAULT 'pending',
        archived boolean NOT NULL DEFAULT false,
        tracking_number text,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.order_status_history (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id uuid NOT NULL REFERENCES public.orders(id),
        status text NOT NULL,
        previous_status text,
        changed_by uuid,
        changed_by_email text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE public.notifications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id uuid REFERENCES public.orders(id),
        channel text NOT NULL DEFAULT 'email',
        recipient text NOT NULL,
        message text NOT NULL,
        status text NOT NULL DEFAULT 'pending',
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE OR REPLACE FUNCTION public.status_label(s text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT s $$;
    `);
    await db.unsafe(read("review/0023_order_status_notifications.sql"));
    await db.unsafe(`
      CREATE TRIGGER orders_status_after_insert AFTER INSERT ON public.orders
      FOR EACH ROW EXECUTE FUNCTION public.on_order_status();
      CREATE TRIGGER orders_status_before_update BEFORE UPDATE ON public.orders
      FOR EACH ROW EXECUTE FUNCTION public.on_order_status();
    `);
  });

  afterAll(async () => {
    if (db) await db.end();
  });

  it("creates unique history-linked notifications only on real transitions, never on insert or no-op updates", async () => {
    const [order] = await db`
      INSERT INTO public.orders (order_number, email, status)
      VALUES ('JW-9001', 'buyer@example.invalid', 'received')
      RETURNING id
    `;
    const orderId = String(order!["id"]);

    // Initial INSERT creates history row but ZERO notifications
    const afterInsert = await db`SELECT * FROM public.notifications WHERE order_id = ${orderId}::uuid`;
    expect(afterInsert).toHaveLength(0);

    // No-op updates (archive, tracking, same status) create ZERO notifications
    await db`UPDATE public.orders SET archived = true WHERE id = ${orderId}::uuid`;
    await db`UPDATE public.orders SET tracking_number = '1Z999' WHERE id = ${orderId}::uuid`;
    await db`UPDATE public.orders SET status = 'received' WHERE id = ${orderId}::uuid`;
    const afterNoOp = await db`SELECT * FROM public.notifications WHERE order_id = ${orderId}::uuid`;
    expect(afterNoOp).toHaveLength(0);

    // Real transition creates linked notification with unique history_id + idempotency_key
    await db`UPDATE public.orders SET status = 'preparing' WHERE id = ${orderId}::uuid`;
    const [n1] = await db`SELECT * FROM public.notifications WHERE order_id = ${orderId}::uuid`;
    expect(n1?.["status"]).toBe("pending");
    expect(n1?.["status_key"]).toBe("preparing");
    expect(n1?.["history_id"]).toBeTruthy();
    expect(n1?.["idempotency_key"]).toBe(`order-status-${n1!["history_id"]}`);

    // Duplicate notification for the same history_id is blocked by unique index
    await expect(
      db`INSERT INTO public.notifications (order_id, recipient, message, history_id) VALUES (${orderId}::uuid, 'buyer@example.invalid', 'dup', ${n1!["history_id"]}::uuid)`,
    ).rejects.toThrow(/duplicate key|unique/i);

    // Legitimate repeat transition (preparing -> ready_for_pickup -> preparing) gets new unique history_id
    await db`UPDATE public.orders SET status = 'ready_for_pickup' WHERE id = ${orderId}::uuid`;
    await db`UPDATE public.orders SET status = 'preparing' WHERE id = ${orderId}::uuid`;
    const allNotifs = await db`SELECT id, history_id, status_key, idempotency_key FROM public.notifications WHERE order_id = ${orderId}::uuid ORDER BY created_at`;
    expect(allNotifs).toHaveLength(3);
    expect(new Set(allNotifs.map((n) => n["history_id"])).size).toBe(3);
    expect(new Set(allNotifs.map((n) => n["idempotency_key"])).size).toBe(3);
  });
});