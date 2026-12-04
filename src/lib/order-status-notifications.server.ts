import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { orderStatusInput } from "./admin.schemas";
import {
  buildOrderTrackingUrl,
  buildOrderWhatsAppUrl,
  evaluateStatusNotificationEligibility,
  normalizeOrderLocale,
  sanitizeNotificationError,
} from "./order-status-notifications";

type OrderRow = Database["public"]["Tables"]["orders"]["Row"];

export interface NotificationDispatchResult {
  notificationId: string | null;
  historyId: string | null;
  status: "accepted" | "suppressed" | "skipped" | "failed" | "already_processed";
  idempotencyKey?: string;
  reason?: string;
  error?: string;
}

export interface AdminOrderUpdateResult {
  order: OrderRow;
  statusChanged: boolean;
  notification: NotificationDispatchResult | null;
}

async function readConfiguredWhatsApp(): Promise<string | null> {
  const { data } = await supabaseAdmin
    .from("settings")
    .select("value")
    .eq("key", "whatsapp")
    .maybeSingle();
  return data?.value ?? null;
}

async function findLatestTransitionRecords(orderId: string, nextStatus: string, previousStatus: string) {
  const [{ data: historyRows }, { data: notifRows }] = await Promise.all([
    supabaseAdmin
      .from("order_status_history")
      .select("id, status, previous_status, created_at")
      .eq("order_id", orderId)
      .eq("status", nextStatus)
      .eq("previous_status", previousStatus)
      .order("created_at", { ascending: false })
      .limit(1),
    supabaseAdmin
      .from("notifications")
      .select("id, order_id, status, recipient, created_at")
      .eq("order_id", orderId)
      .eq("channel", "email")
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1),
  ]);
  return {
    history: historyRows?.[0] ?? null,
    notification: notifRows?.[0] ?? null,
  };
}

async function dispatchNotificationRow(params: {
  notificationId: string;
  historyId: string | null;
  order: OrderRow;
  targetStatus: string;
}): Promise<NotificationDispatchResult> {
  const { notificationId, historyId, order, targetStatus } = params;

  // Atomic claim prevents concurrent duplicate sends for the same transition row.
  const { data: claimed, error: claimError } = await supabaseAdmin
    .from("notifications")
    .update({ status: "sending" })
    .eq("id", notificationId)
    .in("status", ["pending", "failed"])
    .select("id, order_id, status")
    .maybeSingle();

  if (claimError || !claimed) {
    return {
      notificationId,
      historyId,
      status: "already_processed",
      reason: "Notification was already sent or is currently being processed.",
    };
  }

  const recipientEmail = order.email.trim();
  const idempotencyKey = historyId
    ? `order-status-${historyId}`
    : `order-status-notif-${notificationId}`;

  if (!recipientEmail) {
    await supabaseAdmin
      .from("notifications")
      .update({ status: "failed" })
      .eq("id", notificationId);
    return {
      notificationId,
      historyId,
      status: "failed",
      idempotencyKey,
      error: "Order has no customer email address.",
    };
  }

  try {
    const configuredWhatsApp = await readConfiguredWhatsApp();
    const { sendTemplateEmail } = await import("./email-templates/send-email");
    const result = await sendTemplateEmail("order-status-update", recipientEmail, {
      idempotencyKey,
      templateData: {
        customerName: order.customer_name,
        orderNumber: order.order_number,
        status: targetStatus,
        deliveryMethod: order.delivery_method,
        carrier: order.carrier,
        trackingNumber: order.tracking_number,
        trackingUrl: buildOrderTrackingUrl(order.order_number),
        whatsappUrl: buildOrderWhatsAppUrl(order.order_number, configuredWhatsApp),
        locale: normalizeOrderLocale(null),
      },
    });

    const finalStatus = result.sent ? "accepted" : "suppressed";
    await supabaseAdmin
      .from("notifications")
      .update({ status: finalStatus })
      .eq("id", notificationId);

    return {
      notificationId,
      historyId,
      status: finalStatus,
      idempotencyKey,
      ...(result.sent ? {} : { reason: result.reason }),
    };
  } catch (err) {
    const message = sanitizeNotificationError(err);
    await supabaseAdmin
      .from("notifications")
      .update({ status: "failed" })
      .eq("id", notificationId);
    return {
      notificationId,
      historyId,
      status: "failed",
      idempotencyKey,
      error: message,
    };
  }
}

/**
 * Updates an order using the authenticated admin client (preserving RLS and
 * auth.uid()/email in order_status_history), then dispatches a transactional
 * status email ONLY when a real eligible status transition committed.
 */
export async function updateAdminOrderCore(params: {
  supabase: SupabaseClient<Database>;
  orderId: string;
  patch: unknown;
}): Promise<AdminOrderUpdateResult> {
  const parsedPatch = orderStatusInput.parse(params.patch);

  const { data: before, error: readError } = await params.supabase
    .from("orders")
    .select("*")
    .eq("id", params.orderId)
    .maybeSingle();

  if (readError) throw new Error("Could not read order");
  if (!before) throw new Error("Order not found");

  const { data: updated, error: updateError } = await params.supabase
    .from("orders")
    .update(parsedPatch as never)
    .eq("id", params.orderId)
    .select("*")
    .single();

  if (updateError || !updated) throw new Error(updateError?.message || "Could not update order");

  const statusChanged = updated.status !== before.status;
  if (!statusChanged) {
    return { order: updated, statusChanged: false, notification: null };
  }

  const { history, notification } = await findLatestTransitionRecords(
    updated.id,
    updated.status,
    before.status,
  );

  const eligibility = evaluateStatusNotificationEligibility({
    previousStatus: before.status,
    nextStatus: updated.status,
    paymentMethod: updated.payment_method,
    providerPaymentVerified: updated.provider_payment_verified,
    paidEmailSentAt: updated.paid_email_sent_at,
  });

  if (!eligibility.send) {
    if (notification) {
      await supabaseAdmin
        .from("notifications")
        .update({ status: "skipped" })
        .eq("id", notification.id)
        .eq("status", "pending");
    }
    return {
      order: updated,
      statusChanged: true,
      notification: {
        notificationId: notification?.id ?? null,
        historyId: history?.id ?? null,
        status: "skipped",
        reason: eligibility.summary,
      },
    };
  }

  if (!notification) {
    return {
      order: updated,
      statusChanged: true,
      notification: {
        notificationId: null,
        historyId: history?.id ?? null,
        status: "failed",
        error: "Queued notification record was not found for this transition.",
      },
    };
  }

  const dispatch = await dispatchNotificationRow({
    notificationId: notification.id,
    historyId: history?.id ?? null,
    order: updated,
    targetStatus: updated.status,
  });

  return { order: updated, statusChanged: true, notification: dispatch };
}

/**
 * Durable manual retry for a pending or failed order status notification.
 * Reuses the transition's stable history-based idempotency key and reads the
 * customer's email exclusively from the database order row.
 */
export async function retryOrderNotificationCore(notificationId: string): Promise<NotificationDispatchResult> {
  const { data: notif, error: notifError } = await supabaseAdmin
    .from("notifications")
    .select("id, order_id, channel, recipient, status, created_at")
    .eq("id", notificationId)
    .maybeSingle();

  if (notifError || !notif) throw new Error("Notification not found");
  if (notif.channel !== "email") throw new Error("Only email notifications can be retried");
  if (notif.status !== "pending" && notif.status !== "failed") {
    return {
      notificationId: notif.id,
      historyId: null,
      status: "already_processed",
      reason: "Notification is not pending or failed.",
    };
  }
  if (!notif.order_id) throw new Error("Notification is not linked to an order");

  const { data: order, error: orderError } = await supabaseAdmin
    .from("orders")
    .select("*")
    .eq("id", notif.order_id)
    .maybeSingle();

  if (orderError || !order) throw new Error("Order not found");

  const { data: historyRows } = await supabaseAdmin
    .from("order_status_history")
    .select("id, status, previous_status, created_at")
    .eq("order_id", order.id)
    .not("previous_status", "is", null)
    .order("created_at", { ascending: false })
    .limit(20);

  const notifMs = new Date(notif.created_at).getTime();
  const matchedHistory = (historyRows ?? []).reduce<(typeof historyRows extends (infer T)[] | null ? T : never) | null>(
    (best, row) => {
      const diff = Math.abs(new Date(row.created_at).getTime() - notifMs);
      if (!best) return diff <= 10_000 ? row : null;
      const bestDiff = Math.abs(new Date(best.created_at).getTime() - notifMs);
      return diff < bestDiff ? row : best;
    },
    null,
  );

  const targetStatus = matchedHistory?.status ?? order.status;
  const previousStatus = matchedHistory?.previous_status ?? null;

  const eligibility = evaluateStatusNotificationEligibility({
    previousStatus,
    nextStatus: targetStatus,
    paymentMethod: order.payment_method,
    providerPaymentVerified: order.provider_payment_verified,
    paidEmailSentAt: order.paid_email_sent_at,
  });

  if (!eligibility.send) {
    await supabaseAdmin
      .from("notifications")
      .update({ status: "skipped" })
      .eq("id", notif.id)
      .in("status", ["pending", "failed"]);
    return {
      notificationId: notif.id,
      historyId: matchedHistory?.id ?? null,
      status: "skipped",
      reason: eligibility.summary,
    };
  }

  return dispatchNotificationRow({
    notificationId: notif.id,
    historyId: matchedHistory?.id ?? null,
    order,
    targetStatus,
  });
}