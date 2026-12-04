import { socialLinks } from "./site-data";

export type OrderNotificationLocale = "en" | "es" | "bilingual";

export const VERIFIED_STORE_ADDRESS = "61 Pine Aire Dr, Bay Shore, NY 11706";
export const VERIFIED_LOGO_URL = "https://javwireless.app/jav-logo.png";
export const SITE_ORIGIN = "https://javwireless.app";

const VALID_MANUAL_PAYMENT_METHODS = new Set(["zelle", "store"]);

export interface StatusCopyEntry {
  labelEn: string;
  labelEs: string;
  subjectEn: string;
  subjectEs: string;
  messageEn: string;
  messageEs: string;
}

const STATUS_COPY: Record<string, StatusCopyEntry> = {
  received: {
    labelEn: "Order received",
    labelEs: "Pedido recibido",
    subjectEn: "Order received",
    subjectEs: "Pedido recibido",
    messageEn: "We have received your order and will keep you updated as it progresses.",
    messageEs: "Recibimos tu pedido y te avisaremos conforme avance.",
  },
  payment_pending: {
    labelEn: "Payment pending",
    labelEs: "Pago pendiente",
    subjectEn: "Payment pending",
    subjectEs: "Pago pendiente",
    messageEn: "Your order is waiting for payment verification. We will notify you once payment is confirmed.",
    messageEs: "Tu pedido espera verificación de pago. Te avisaremos cuando se confirme.",
  },
  payment_confirmed: {
    labelEn: "Payment confirmed",
    labelEs: "Pago confirmado",
    subjectEn: "Payment confirmed",
    subjectEs: "Pago confirmado",
    messageEn: "Your store payment has been confirmed. We are moving your order to the next step.",
    messageEs: "Confirmamos tu pago en tienda. Estamos avanzando tu pedido al siguiente paso.",
  },
  preparing: {
    labelEn: "Preparing order",
    labelEs: "Preparando pedido",
    subjectEn: "Your order is being prepared",
    subjectEs: "Estamos preparando tu pedido",
    messageEn: "Our team is currently preparing your order.",
    messageEs: "Nuestro equipo está preparando tu pedido.",
  },
  prepared: {
    labelEn: "Order prepared",
    labelEs: "Pedido preparado",
    subjectEn: "Your order is prepared",
    subjectEs: "Tu pedido está preparado",
    messageEn: "Your order has been prepared and is moving to the next fulfillment step.",
    messageEs: "Tu pedido ya fue preparado y pasa al siguiente paso de entrega.",
  },
  ready_for_pickup: {
    labelEn: "Ready for pickup",
    labelEs: "Listo para recoger",
    subjectEn: "Your order is ready for pickup",
    subjectEs: "Tu pedido está listo para recoger",
    messageEn: `Your order is ready for in-store pickup at ${VERIFIED_STORE_ADDRESS}. Please bring your order number when you arrive.`,
    messageEs: `Tu pedido está listo para recoger en tienda en ${VERIFIED_STORE_ADDRESS}. Presenta tu número de pedido al llegar.`,
  },
  picked_up: {
    labelEn: "Picked up",
    labelEs: "Recogido",
    subjectEn: "Order picked up",
    subjectEs: "Pedido recogido",
    messageEn: "Your order has been picked up. Thank you for shopping with JAV Wireless.",
    messageEs: "Tu pedido fue recogido. Gracias por comprar en JAV Wireless.",
  },
  handed_to_carrier: {
    labelEn: "Handed to carrier",
    labelEs: "Entregado a paquetería",
    subjectEn: "Your order was handed to the carrier",
    subjectEs: "Tu pedido fue entregado a paquetería",
    messageEn: "Your order has been handed over to the shipping carrier.",
    messageEs: "Tu pedido fue entregado a la empresa de paquetería.",
  },
  in_transit: {
    labelEn: "In transit",
    labelEs: "En camino",
    subjectEn: "Your order is in transit",
    subjectEs: "Tu pedido está en camino",
    messageEn: "Your shipment is on its way.",
    messageEs: "Tu envío está en camino.",
  },
  delivered: {
    labelEn: "Delivered",
    labelEs: "Entregado",
    subjectEn: "Order delivered",
    subjectEs: "Pedido entregado",
    messageEn: "Your order has been marked as delivered. Thank you for choosing JAV Wireless.",
    messageEs: "Tu pedido figura como entregado. Gracias por elegir JAV Wireless.",
  },
  cancelled: {
    labelEn: "Cancelled",
    labelEs: "Cancelado",
    subjectEn: "Order cancelled",
    subjectEs: "Pedido cancelado",
    messageEn: "This order has been cancelled. If you have questions or need assistance with next steps, please contact JAV Wireless.",
    messageEs: "Este pedido fue cancelado. Si tienes preguntas o necesitas ayuda con los siguientes pasos, contáctanos en JAV Wireless.",
  },
};

export function resolveOrderStatusCopy(status: string): StatusCopyEntry {
  return (
    STATUS_COPY[status] ?? {
      labelEn: status,
      labelEs: status,
      subjectEn: "Order status update",
      subjectEs: "Actualización de pedido",
      messageEn: "Your order status has been updated.",
      messageEs: "El estado de tu pedido fue actualizado.",
    }
  );
}

export function normalizeOrderLocale(savedLocale?: string | null): OrderNotificationLocale {
  const v = savedLocale?.trim().toLowerCase();
  if (v === "en" || v === "en-us") return "en";
  if (v === "es" || v === "es-es" || v === "es-mx" || v === "es-us") return "es";
  return "bilingual";
}

export function buildOrderTrackingUrl(orderNumber: string): string {
  const clean = orderNumber.trim();
  if (!clean) return `${SITE_ORIGIN}/seguimiento`;
  return `${SITE_ORIGIN}/seguimiento?orden=${encodeURIComponent(clean)}`;
}

export function extractWhatsAppDigits(raw?: string | null): string | null {
  if (!raw) return null;
  const urlMatch = raw.match(/wa\.me\/(\d{10,15})/);
  if (urlMatch?.[1]) return urlMatch[1];
  const digits = raw.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

export function buildOrderWhatsAppUrl(orderNumber: string, configuredWhatsApp?: string | null): string {
  const digits = extractWhatsAppDigits(configuredWhatsApp) ?? extractWhatsAppDigits(socialLinks.whatsapp);
  if (!digits) return `${SITE_ORIGIN}/contacto`;
  const text = `Hi JAV Wireless, I have a question about order #${orderNumber.trim()}.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export type SendEligibility =
  | { send: true }
  | {
      send: false;
      reason:
        | "no_status_change"
        | "duplicate_payment_receipt"
        | "verified_payment_email_handles"
        | "unverified_provider_payment";
      summary: string;
    };

export function evaluateStatusNotificationEligibility(input: {
  previousStatus: string | null | undefined;
  nextStatus: string;
  paymentMethod: string;
  providerPaymentVerified: boolean;
  paidEmailSentAt: string | null;
}): SendEligibility {
  if (input.previousStatus === input.nextStatus) {
    return { send: false, reason: "no_status_change", summary: "No status change." };
  }
  if (input.nextStatus === "payment_confirmed") {
    if (input.paidEmailSentAt) {
      return {
        send: false,
        reason: "duplicate_payment_receipt",
        summary: "Skipped: payment confirmation email was already sent.",
      };
    }
    if (input.providerPaymentVerified) {
      return {
        send: false,
        reason: "verified_payment_email_handles",
        summary: "Skipped: verified provider payment receipt handles this transition.",
      };
    }
    if (!VALID_MANUAL_PAYMENT_METHODS.has(input.paymentMethod)) {
      return {
        send: false,
        reason: "unverified_provider_payment",
        summary: "Skipped: card/PayPal payment requires provider verification before confirming by email.",
      };
    }
  }
  return { send: true };
}

export function sanitizeNotificationError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "Email provider error";
  return raw.replace(/[\r\n]+/g, " ").replace(/Bearer\s+\S+/gi, "[redacted]").trim().slice(0, 160) || "Email provider error";
}

export function notificationStatusLabel(status: string): string {
  switch (status) {
    case "pending":
      return "Queued (not sent)";
    case "sending":
      return "Sending…";
    case "accepted":
    case "sent":
      return "Accepted by provider";
    case "suppressed":
      return "Suppressed (unsubscribed/bounced)";
    case "skipped":
      return "Skipped";
    case "failed":
      return "Failed";
    default:
      return status;
  }
}

export const isRetryableNotificationStatus = (status: string) => status === "pending" || status === "failed";