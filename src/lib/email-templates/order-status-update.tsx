import * as React from "react";
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Section,
  Text,
} from "@react-email/components";
import {
  VERIFIED_LOGO_URL,
  VERIFIED_STORE_ADDRESS,
  normalizeOrderLocale,
  resolveOrderStatusCopy,
  type OrderNotificationLocale,
} from "../order-status-notifications";
import type { TemplateEntry } from "./registry";

export interface OrderStatusUpdateProps {
  customerName?: string;
  orderNumber?: string;
  status?: string;
  deliveryMethod?: string;
  carrier?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string;
  whatsappUrl?: string;
  locale?: OrderNotificationLocale;
}

const SHIPPING_TRACKING_STATUSES = new Set(["handed_to_carrier", "in_transit", "delivered"]);

function OrderStatusUpdateEmail({
  customerName = "Customer",
  orderNumber = "",
  status = "preparing",
  deliveryMethod = "pickup",
  carrier = null,
  trackingNumber = null,
  trackingUrl = "https://javwireless.app/seguimiento",
  whatsappUrl = "https://javwireless.app/contacto",
  locale,
}: OrderStatusUpdateProps) {
  const lang = normalizeOrderLocale(locale);
  const copy = resolveOrderStatusCopy(status);
  const showEn = lang === "en" || lang === "bilingual";
  const showEs = lang === "es" || lang === "bilingual";
  const safeName = customerName.trim() || "Customer";
  const cleanCarrier = carrier?.trim() || "";
  const cleanTracking = trackingNumber?.trim() || "";
  const showShippingDetails =
    deliveryMethod === "shipping" &&
    SHIPPING_TRACKING_STATUSES.has(status) &&
    Boolean(cleanCarrier || cleanTracking);
  const showPickupAddress = status === "ready_for_pickup";
  const deliveryTextEn = deliveryMethod === "shipping" ? "Shipping" : "In-store pickup";
  const deliveryTextEs = deliveryMethod === "shipping" ? "Envío" : "Recogida en tienda";

  const previewText =
    lang === "es"
      ? `Pedido #${orderNumber}: ${copy.labelEs} — JAV Wireless`
      : `Order #${orderNumber}: ${copy.labelEn} — JAV Wireless`;

  return (
    <Html lang={lang === "es" ? "es" : "en"} dir="ltr">
      <Head />
      <Preview>{previewText}</Preview>
      <Body style={body}>
        <Container style={container}>
          <Section style={header}>
            <Img src={VERIFIED_LOGO_URL} alt="JAV Wireless" width="44" height="44" style={logo} />
            <Text style={brandTitle}>
              JAV <span style={brandAccent}>Wireless</span>
            </Text>
          </Section>

          <Section style={content}>
            <Text style={eyebrow}>
              {lang === "es" ? `PEDIDO #${orderNumber}` : `ORDER #${orderNumber}`}
            </Text>

            <Heading style={heading}>
              {lang === "es" ? copy.labelEs : copy.labelEn}
            </Heading>
            {lang === "bilingual" && (
              <Text style={subHeading} lang="es">
                {copy.labelEs}
              </Text>
            )}

            <Section style={statusBadgeWrap}>
              <Text style={statusBadge}>
                {lang === "es" ? copy.labelEs : lang === "bilingual" ? `${copy.labelEn} · ${copy.labelEs}` : copy.labelEn}
              </Text>
            </Section>

            {showEn && (
              <>
                <Text style={paragraph}>Hi {safeName},</Text>
                <Text style={paragraph}>{copy.messageEn}</Text>
              </>
            )}

            {showEs && (
              <Text style={lang === "bilingual" ? paragraphEs : paragraph} lang="es">
                {lang === "es" ? `Hola ${safeName}, ` : ""}
                {copy.messageEs}
              </Text>
            )}

            <Section style={detailsBox}>
              <Text style={detailRow}>
                <strong>{lang === "es" ? "Referencia:" : "Order reference:"}</strong> #{orderNumber}
              </Text>
              <Text style={detailRow}>
                <strong>{lang === "es" ? "Entrega:" : "Delivery:"}</strong>{" "}
                {lang === "es" ? deliveryTextEs : lang === "bilingual" ? `${deliveryTextEn} / ${deliveryTextEs}` : deliveryTextEn}
              </Text>
              {showPickupAddress && (
                <Text style={detailRow}>
                  <strong>{lang === "es" ? "Dirección de tienda:" : "Store address:"}</strong> {VERIFIED_STORE_ADDRESS}
                </Text>
              )}
              {showShippingDetails && cleanCarrier && (
                <Text style={detailRow}>
                  <strong>{lang === "es" ? "Paquetería:" : "Carrier:"}</strong> {cleanCarrier}
                </Text>
              )}
              {showShippingDetails && cleanTracking && (
                <Text style={detailRow}>
                  <strong>{lang === "es" ? "Número de guía:" : "Tracking number:"}</strong> {cleanTracking}
                </Text>
              )}
            </Section>

            <Section style={actions}>
              <Button href={trackingUrl} style={primaryButton}>
                {lang === "es" ? "Ver estado de mi pedido" : "Track your order"}
              </Button>
              <Text style={helperNote}>
                {lang === "es"
                  ? "Ingresa tu correo o teléfono en la página de seguimiento para ver tu pedido."
                  : "Enter the email or phone used on your order on the tracking page to view full details."}
              </Text>
              <Button href={whatsappUrl} style={whatsappButton}>
                {lang === "es" ? "Contactar por WhatsApp" : "Contact JAV Wireless on WhatsApp"}
              </Button>
            </Section>
          </Section>

          <Hr style={divider} />
          <Section style={footer}>
            <Text style={footerText}>JAV Wireless · {VERIFIED_STORE_ADDRESS}</Text>
            <Text style={footerText}>
              <Link href="https://javwireless.app" style={footerLink}>
                javwireless.app
              </Link>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export const template = {
  component: OrderStatusUpdateEmail,
  subject: (d: Record<string, any>) => {
    const copy = resolveOrderStatusCopy(String(d["status"] ?? ""));
    const lang = normalizeOrderLocale(d["locale"] as string | undefined);
    const ref = d["orderNumber"] ? ` #${d["orderNumber"]}` : "";
    return lang === "es"
      ? `JAV Wireless — Pedido${ref}: ${copy.subjectEs}`
      : `JAV Wireless — Order${ref}: ${copy.subjectEn}`;
  },
  displayName: "Order status update",
  previewData: {
    customerName: "Alex Rivera",
    orderNumber: "JW-1042",
    status: "ready_for_pickup",
    deliveryMethod: "pickup",
    trackingUrl: "https://javwireless.app/seguimiento?orden=JW-1042",
    whatsappUrl: "https://wa.me/16314553150?text=Hi%20JAV%20Wireless%2C%20I%20have%20a%20question%20about%20order%20%23JW-1042.",
    locale: "bilingual",
  },
} satisfies TemplateEntry;

const body = { backgroundColor: "#ffffff", fontFamily: "Arial, Helvetica, sans-serif", color: "#111827", margin: "0", padding: "16px 0" };
const container = { maxWidth: "560px", margin: "0 auto", border: "1px solid #e5e7eb", borderRadius: "10px", overflow: "hidden" as const, backgroundColor: "#ffffff" };
const header = { backgroundColor: "#0b1f44", padding: "20px 24px", textAlign: "left" as const };
const logo = { display: "inline-block", verticalAlign: "middle", marginRight: "10px", borderRadius: "6px" };
const brandTitle = { display: "inline-block", verticalAlign: "middle", color: "#ffffff", fontSize: "20px", fontWeight: "700", margin: "0" };
const brandAccent = { color: "#e11d48" };
const content = { padding: "24px" };
const eyebrow = { fontSize: "12px", fontWeight: "700", letterSpacing: "0.06em", color: "#6b7280", margin: "0 0 6px 0" };
const heading = { fontSize: "22px", lineHeight: "28px", fontWeight: "700", color: "#0b1f44", margin: "0" };
const subHeading = { fontSize: "14px", color: "#4b5563", margin: "4px 0 0 0" };
const statusBadgeWrap = { margin: "16px 0" };
const statusBadge = { display: "inline-block", backgroundColor: "#eef2ff", color: "#0b1f44", border: "1px solid #c7d2fe", borderRadius: "999px", padding: "6px 14px", fontSize: "13px", fontWeight: "700", margin: "0" };
const paragraph = { fontSize: "15px", lineHeight: "22px", color: "#1f2937", margin: "0 0 12px 0" };
const paragraphEs = { fontSize: "14px", lineHeight: "21px", color: "#4b5563", margin: "0 0 14px 0" };
const detailsBox = { backgroundColor: "#f8fafc", border: "1px solid #e5e7eb", borderRadius: "8px", padding: "14px 16px", margin: "16px 0" };
const detailRow = { fontSize: "14px", lineHeight: "20px", color: "#1f2937", margin: "0 0 6px 0" };
const actions = { marginTop: "20px", textAlign: "center" as const };
const primaryButton = { backgroundColor: "#c81e2b", color: "#ffffff", borderRadius: "8px", fontSize: "14px", fontWeight: "700", textDecoration: "none", padding: "12px 22px", display: "inline-block" };
const helperNote = { fontSize: "12px", lineHeight: "18px", color: "#6b7280", margin: "10px 0 16px 0" };
const whatsappButton = { backgroundColor: "#0b1f44", color: "#ffffff", borderRadius: "8px", fontSize: "14px", fontWeight: "700", textDecoration: "none", padding: "11px 20px", display: "inline-block" };
const divider = { borderColor: "#e5e7eb", margin: "0" };
const footer = { padding: "16px 24px", textAlign: "center" as const };
const footerText = { fontSize: "12px", color: "#6b7280", margin: "0 0 4px 0" };
const footerLink = { color: "#0b1f44", textDecoration: "underline" };