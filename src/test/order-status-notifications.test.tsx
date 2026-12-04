// @vitest-environment node
import * as React from "react";
import { render } from "@react-email/render";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  adminFrom: vi.fn(),
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mocks.adminFrom },
}));
vi.mock("@/lib/email-templates/send-email", () => ({
  sendTemplateEmail: mocks.send,
}));

import { template as orderStatusTemplate } from "@/lib/email-templates/order-status-update";
import { orderStatuses } from "@/lib/admin.schemas";
import {
  VERIFIED_LOGO_URL,
  VERIFIED_STORE_ADDRESS,
  buildOrderTrackingUrl,
  buildOrderWhatsAppUrl,
  evaluateStatusNotificationEligibility,
  notificationStatusLabel,
} from "@/lib/order-status-notifications";
import {
  retryOrderNotificationCore,
  updateAdminOrderCore,
} from "@/lib/order-status-notifications.server";
import { adminUpdateOrderStatus } from "@/lib/api-handlers.server";

interface MockOrder {
  id: string;
  order_number: string;
  customer_name: string;
  email: string;
  phone: string;
  address: string | null;
  delivery_method: string;
  payment_method: string;
  payment_reference: string | null;
  status: string;
  tracking_number: string | null;
  carrier: string | null;
  subtotal: number;
  total: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
  payment_status: string;
  archived: boolean;
  checkout_key: string | null;
  checkout_fingerprint: string | null;
  provider_payment_verified: boolean;
  provider_currency: string | null;
  provider_actual_fee: number | null;
  provider_fee_currency: string | null;
  paid_email_sent_at: string | null;
}

function makeOrder(overrides: Partial<MockOrder> = {}): MockOrder {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    order_number: "JW-2042",
    customer_name: "Maria Gomez",
    email: "customer@example.invalid",
    phone: "6315550100",
    address: null,
    delivery_method: "pickup",
    payment_method: "zelle",
    payment_reference: "Z-123",
    status: "received",
    tracking_number: null,
    carrier: null,
    subtotal: 630,
    total: 630,
    notes: null,
    created_at: "2026-12-04T12:00:00Z",
    updated_at: "2026-12-04T12:00:00Z",
    payment_status: "pending",
    archived: false,
    checkout_key: null,
    checkout_fingerprint: null,
    provider_payment_verified: false,
    provider_currency: null,
    provider_actual_fee: null,
    provider_fee_currency: null,
    paid_email_sent_at: null,
    ...overrides,
  };
}

function createDbHarness(initialOrder: MockOrder, opts: { claimSucceeds?: boolean; whatsapp?: string } = {}) {
  let currentOrder = { ...initialOrder };
  const historyRows: Array<{ id: string; order_id: string; status: string; previous_status: string | null; created_at: string }> = [];
  const notifications: Array<{ id: string; order_id: string; channel: string; recipient: string; status: string; created_at: string }> = [];
  let seq = 1;

  const adminClient = {
    from: vi.fn((table: string) => {
      if (table !== "orders") throw new Error(`Unexpected adminClient table: ${table}`);
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { ...currentOrder }, error: null }),
          }),
        }),
        update: (patch: Partial<MockOrder>) => ({
          eq: () => ({
            select: () => ({
              single: async () => {
                const prev = currentOrder.status;
                currentOrder = { ...currentOrder, ...patch };
                if (currentOrder.status !== prev) {
                  const now = new Date(Date.UTC(2026, 11, 4, 12, seq, 0)).toISOString();
                  const hId = `22222222-2222-4222-8222-22222222220${seq}`;
                  const nId = `33333333-3333-4333-8333-33333333330${seq}`;
                  seq += 1;
                  historyRows.push({ id: hId, order_id: currentOrder.id, status: currentOrder.status, previous_status: prev, created_at: now });
                  notifications.push({ id: nId, order_id: currentOrder.id, channel: "email", recipient: currentOrder.email, status: "pending", created_at: now });
                }
                return { data: { ...currentOrder }, error: null };
              },
            }),
          }),
        }),
      };
    }),
  };

  mocks.adminFrom.mockImplementation((table: string) => {
    if (table === "settings") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { value: opts.whatsapp ?? "+1 (631) 455-3150" }, error: null }),
          }),
        }),
      };
    }
    if (table === "orders") {
      return {
        select: () => ({
          eq: (_col: string, id: string) => ({
            maybeSingle: async () => ({ data: id === currentOrder.id ? { ...currentOrder } : null, error: null }),
          }),
        }),
      };
    }
    if (table === "order_status_history") {
      const filters: Record<string, unknown> = {};
      const chain = {
        select: () => chain,
        eq: (k: string, v: unknown) => { filters[k] = v; return chain; },
        not: () => chain,
        order: () => chain,
        limit: async () => {
          const matched = [...historyRows]
            .reverse()
            .filter((r) =>
              (!filters["order_id"] || r.order_id === filters["order_id"]) &&
              (!filters["status"] || r.status === filters["status"]) &&
              (!filters["previous_status"] || r.previous_status === filters["previous_status"]),
            );
          return { data: matched, error: null };
        },
      };
      return chain;
    }
    if (table === "notifications") {
      return {
        select: () => {
          const filters: Record<string, unknown> = {};
          const chain = {
            eq: (k: string, v: unknown) => { filters[k] = v; return chain; },
            order: () => chain,
            limit: async () => {
              const matched = [...notifications]
                .reverse()
                .filter((n) =>
                  (!filters["order_id"] || n.order_id === filters["order_id"]) &&
                  (!filters["channel"] || n.channel === filters["channel"]) &&
                  (!filters["status"] || n.status === filters["status"]),
                );
              return { data: matched, error: null };
            },
            maybeSingle: async () => ({
              data: notifications.find((n) => n.id === filters["id"]) ?? null,
              error: null,
            }),
          };
          return chain;
        },
        update: (patch: { status: string }) => {
          let targetId = "";
          let allowedStatuses: string[] | null = null;
          const applyUpdate = () => {
            const row = notifications.find((n) => n.id === targetId);
            if (!row) return null;
            if (allowedStatuses && !allowedStatuses.includes(row.status)) return null;
            if (patch.status === "sending" && opts.claimSucceeds === false) return null;
            row.status = patch.status;
            return { ...row };
          };
          const chain: Record<string, any> = {
            eq: (k: string, v: string) => {
              if (k === "id") targetId = v;
              if (k === "status") allowedStatuses = [v];
              return chain;
            },
            in: (_k: string, vals: string[]) => {
              allowedStatuses = vals;
              return chain;
            },
            select: () => ({
              maybeSingle: async () => ({ data: applyUpdate(), error: null }),
            }),
            then: (resolve: (v: unknown) => void) => {
              applyUpdate();
              resolve({ error: null });
            },
          };
          return chain;
        },
      };
    }
    throw new Error(`Unexpected adminFrom table: ${table}`);
  });

  return { adminClient: adminClient as any, historyRows, notifications, getOrder: () => currentOrder };
}

describe("order status email template & helpers", () => {
  it("renders every actual status cleanly with verified branding, safe tracking URL, and WhatsApp button", async () => {
    for (const status of orderStatuses) {
      const deliveryMethod = ["handed_to_carrier", "in_transit", "delivered"].includes(status) ? "shipping" : "pickup";
      const html = await render(
        React.createElement(orderStatusTemplate.component, {
          customerName: "Alex Rivera",
          orderNumber: "JW-1042",
          status,
          deliveryMethod,
          carrier: deliveryMethod === "shipping" ? "UPS" : null,
          trackingNumber: deliveryMethod === "shipping" ? "1Z999AA10123456784" : null,
          trackingUrl: buildOrderTrackingUrl("JW-1042"),
          whatsappUrl: buildOrderWhatsAppUrl("JW-1042", "+1 (631) 455-3150"),
          locale: "bilingual",
        }),
      );
      expect(html).toContain(VERIFIED_LOGO_URL);
      expect(html).toContain("Alex Rivera");
      expect(html).toContain("#JW-1042");
      expect(html).toContain("https://javwireless.app/seguimiento?orden=JW-1042");
      expect(html).not.toContain("contacto=");
      expect(html).toContain("https://wa.me/16314553150?text=");
      expect(html).toContain("max-width:560px");
      expect(html).not.toContain("<style");
      if (status === "ready_for_pickup") {
        expect(html).toContain(VERIFIED_STORE_ADDRESS);
      }
      if (status === "handed_to_carrier" || status === "in_transit") {
        expect(html).toContain("UPS");
        expect(html).toContain("1Z999AA10123456784");
      }
      if (status === "cancelled") {
        expect(html.toLowerCase()).not.toContain("refund will be issued");
      }
      if (status === "preparing" || status === "ready_for_pickup") {
        expect(html.toLowerCase()).not.toContain("payment verified");
      }
    }
  });

  it("omits carrier/tracking lines when shipping tracking data is absent and supports explicit EN/ES locales", async () => {
    const htmlEn = await render(
      React.createElement(orderStatusTemplate.component, {
        customerName: "Sam",
        orderNumber: "JW-55",
        status: "in_transit",
        deliveryMethod: "shipping",
        carrier: null,
        trackingNumber: null,
        trackingUrl: buildOrderTrackingUrl("JW-55"),
        whatsappUrl: buildOrderWhatsAppUrl("JW-55", "JAV WIRELESSNY COM LLC"),
        locale: "en",
      }),
    );
    expect(htmlEn).not.toContain("Tracking number:");
    expect(htmlEn).not.toContain("Carrier:");
    expect(htmlEn).not.toContain("Tu envío está en camino");
    expect(htmlEn).toContain("https://wa.me/16314553150");

    const htmlEs = await render(
      React.createElement(orderStatusTemplate.component, {
        customerName: "Sam",
        orderNumber: "JW-55",
        status: "preparing",
        deliveryMethod: "pickup",
        trackingUrl: buildOrderTrackingUrl("JW-55"),
        whatsappUrl: buildOrderWhatsAppUrl("JW-55", null),
        locale: "es",
      }),
    );
    expect(htmlEs).toContain("Hola Sam");
    expect(htmlEs).toContain("Nuestro equipo está preparando tu pedido.");
    expect(htmlEs).not.toContain("Hi Sam");
  });

  it("never labels queued pending notifications as sent", () => {
    expect(notificationStatusLabel("pending")).toBe("Queued (not sent)");
    expect(notificationStatusLabel("accepted")).toBe("Accepted by provider");
    expect(notificationStatusLabel("failed")).toBe("Failed");
  });
});

describe("order status notification dispatch, dedup, concurrency, and retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.send.mockResolvedValue({ sent: true });
  });

  it("dispatches to DB order email only (ignoring any injected recipient) with unique history idempotency key", async () => {
    const h = createDbHarness(makeOrder({ status: "received", delivery_method: "shipping", carrier: "FedEx", tracking_number: "FX-8899" }));
    const res = await updateAdminOrderCore({
      supabase: h.adminClient,
      orderId: h.getOrder().id,
      patch: { status: "in_transit", email: "attacker@evil.invalid", recipient: "attacker@evil.invalid" },
    });

    expect(res.statusChanged).toBe(true);
    expect(res.notification?.status).toBe("accepted");
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send).toHaveBeenCalledWith(
      "order-status-update",
      "customer@example.invalid",
      expect.objectContaining({
        idempotencyKey: `order-status-${h.historyRows[0]!.id}`,
        templateData: expect.objectContaining({
          orderNumber: "JW-2042",
          status: "in_transit",
          carrier: "FedEx",
          trackingNumber: "FX-8899",
          trackingUrl: "https://javwireless.app/seguimiento?orden=JW-2042",
        }),
      }),
    );
    expect(h.notifications[0]?.status).toBe("accepted");
  });

  it("does not send emails on same-state save, archive/restore, or tracking-only updates", async () => {
    const h = createDbHarness(makeOrder({ status: "preparing" }));
    const sameState = await updateAdminOrderCore({ supabase: h.adminClient, orderId: h.getOrder().id, patch: { status: "preparing" } });
    const archived = await updateAdminOrderCore({ supabase: h.adminClient, orderId: h.getOrder().id, patch: { archived: true } });
    const trackingOnly = await updateAdminOrderCore({ supabase: h.adminClient, orderId: h.getOrder().id, patch: { carrier: "UPS", tracking_number: "1Z123" } });

    expect(sameState.statusChanged).toBe(false);
    expect(archived.statusChanged).toBe(false);
    expect(trackingOnly.statusChanged).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("deduplicates verified payment receipts and blocks unverified card/PayPal manual payment confirmation emails", async () => {
    // 1) Already has paid_email_sent_at
    const h1 = createDbHarness(makeOrder({ status: "payment_pending", payment_method: "card", provider_payment_verified: true, paid_email_sent_at: "2026-12-04T11:00:00Z" }));
    const r1 = await updateAdminOrderCore({ supabase: h1.adminClient, orderId: h1.getOrder().id, patch: { status: "payment_confirmed" } });
    expect(r1.notification?.status).toBe("skipped");
    expect(mocks.send).not.toHaveBeenCalled();

    // 2) Unverified card payment
    const h2 = createDbHarness(makeOrder({ status: "payment_pending", payment_method: "card", provider_payment_verified: false, paid_email_sent_at: null }));
    const r2 = await updateAdminOrderCore({ supabase: h2.adminClient, orderId: h2.getOrder().id, patch: { status: "payment_confirmed" } });
    expect(r2.notification?.status).toBe("skipped");
    expect(mocks.send).not.toHaveBeenCalled();

    // 3) Authorized manual Zelle confirmation sends once
    const h3 = createDbHarness(makeOrder({ status: "payment_pending", payment_method: "zelle", provider_payment_verified: false, paid_email_sent_at: null }));
    const r3 = await updateAdminOrderCore({ supabase: h3.adminClient, orderId: h3.getOrder().id, patch: { status: "payment_confirmed", payment_status: "confirmed" } });
    expect(r3.notification?.status).toBe("accepted");
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });

  it("prevents concurrent duplicate sends when atomic claim fails", async () => {
    const h = createDbHarness(makeOrder({ status: "received" }), { claimSucceeds: false });
    const res = await updateAdminOrderCore({ supabase: h.adminClient, orderId: h.getOrder().id, patch: { status: "preparing" } });
    expect(res.notification?.status).toBe("already_processed");
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("keeps status save successful on provider failure, supports durable retry with same idempotency key, and blocks re-sending accepted rows", async () => {
    mocks.send.mockRejectedValueOnce(new Error("Temporary provider outage"));
    const h = createDbHarness(makeOrder({ status: "preparing" }));

    const first = await updateAdminOrderCore({ supabase: h.adminClient, orderId: h.getOrder().id, patch: { status: "ready_for_pickup" } });
    expect(first.order.status).toBe("ready_for_pickup");
    expect(first.notification?.status).toBe("failed");
    expect(first.notification?.error).toContain("Temporary provider outage");
    expect(h.notifications[0]?.status).toBe("failed");
    const key1 = first.notification?.idempotencyKey;

    mocks.send.mockResolvedValueOnce({ sent: true });
    const retryRes = await retryOrderNotificationCore(h.notifications[0]!.id);
    expect(retryRes.status).toBe("accepted");
    expect(retryRes.idempotencyKey).toBe(key1);
    expect(h.notifications[0]?.status).toBe("accepted");

    // Retrying an already accepted notification is a no-op
    const secondRetry = await retryOrderNotificationCore(h.notifications[0]!.id);
    expect(secondRetry.status).toBe("already_processed");
    expect(mocks.send).toHaveBeenCalledTimes(2);
  });

  it("handles suppressed recipients cleanly without throwing", async () => {
    mocks.send.mockResolvedValueOnce({ sent: false, reason: "recipient_suppressed" });
    const h = createDbHarness(makeOrder({ status: "preparing" }));
    const res = await updateAdminOrderCore({ supabase: h.adminClient, orderId: h.getOrder().id, patch: { status: "ready_for_pickup" } });
    expect(res.notification?.status).toBe("suppressed");
    expect(h.notifications[0]?.status).toBe("suppressed");
  });

  it("rejects unauthorized REST admin status updates without sending email", async () => {
    const req = new Request("https://javwireless.app/api/admin/orders/11111111-1111-4111-8111-111111111111/status", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "preparing" }),
    });
    const resp = await adminUpdateOrderStatus({ request: req, params: { id: "11111111-1111-4111-8111-111111111111" } });
    expect(resp.status).toBe(401);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it("evaluates eligibility accurately for legitimate repeat transitions", () => {
    expect(
      evaluateStatusNotificationEligibility({
        previousStatus: "ready_for_pickup",
        nextStatus: "preparing",
        paymentMethod: "zelle",
        providerPaymentVerified: false,
        paidEmailSentAt: null,
      }),
    ).toEqual({ send: true });
  });
});