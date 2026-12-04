import * as React from "react";
import { Body, Container, Head, Heading, Html, Preview, Section, Text } from "@react-email/components";
import type { TemplateEntry } from "./registry";

interface Props { name?: string; reference?: string; country?: string; items?: string }
function QuoteConfirmation({ name = "there", reference = "", country = "", items = "" }: Props) {
  return <Html lang="en" dir="ltr"><Head /><Preview>We received your delivery quote request {reference}</Preview><Body style={main}><Container style={container}>
    <Heading style={heading}>We received your quote request</Heading>
    <Text>Hi {name},</Text><Text>Your reference is <strong>{reference}</strong>. Our team will review the destination ({country}), product restrictions, carrier costs, and current availability before sending a final quote.</Text>
    <Section style={box}><Text><strong>Requested items</strong></Text><Text>{items}</Text></Section>
    <Text>No payment was collected and inventory has not been reserved. Delivery depends on destination, package weight and dimensions. Shipping and import duties/taxes are excluded from product prices; your final quote will confirm the complete applicable price and duty responsibility.</Text>
    <Text style={muted}>JAV Wireless will contact you after the manual review. Please do not send payment before accepting a final quote.</Text>
  </Container></Body></Html>;
}
export const template = { component: QuoteConfirmation, subject: (d: Record<string, any>) => `Delivery quote request received — ${d["reference"] ?? "JAV Wireless"}`, displayName: "International quote request confirmation", previewData: { name: "Jane", reference: "IQ-1", country: "CA", items: "1 × Example product" } } satisfies TemplateEntry;
const main = { backgroundColor: "#ffffff", fontFamily: "Arial, sans-serif", color: "#1f2937" };
const container = { padding: "24px", maxWidth: "560px" };
const heading = { color: "#0b1f44", fontSize: "22px" };
const box = { borderTop: "1px solid #e5e7eb", borderBottom: "1px solid #e5e7eb", padding: "8px 0" };
const muted = { color: "#6b7280", fontSize: "12px", marginTop: "24px" };
