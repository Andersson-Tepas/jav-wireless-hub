import * as React from "react";
import { Body, Container, Head, Heading, Html, Preview, Section, Text } from "@react-email/components";
import type { TemplateEntry } from "./registry";

interface Props { scope?: string; name?: string; reference?: string; merchandiseService?: string; transport?: string; duties?: string; brokerage?: string; dutiesPayer?: string; total?: string; expiresAt?: string; items?: string }
function QuoteReady({ scope = "international", name = "there", reference = "", merchandiseService = "", transport = "", duties = "", brokerage = "", dutiesPayer = "DAP", total = "", expiresAt = "", items = "" }: Props) {
  return <Html lang="en" dir="ltr"><Head /><Preview>Your JAV Wireless international quote {reference} is ready</Preview><Body style={main}><Container style={container}>
    <Heading style={heading}>Your delivery quote is ready</Heading><Text>Hi {name},</Text><Text>Reference: <strong>{reference}</strong></Text>
    <Section style={box}><Text><strong>Items</strong></Text><Text>{items}</Text><Text>Consolidated {scope === "domestic" ? "U.S. delivery" : "delivery / landed"} quote: <strong>{total} USD</strong></Text><Text>Includes the approved merchandise, transport and applicable store-collected mandatory charges. {dutiesPayer === "DDP" ? "DDP: the store quote includes reviewed import duties/taxes (none for domestic delivery)." : "DAP: recipient pays import duties/taxes and recipient customs charges separately; they are excluded, not zero."}</Text><Text>Quote expires: {expiresAt}</Text></Section>
    {dutiesPayer === "DAP" && <Text><strong>DAP disclosure:</strong> Customs duties, import taxes, and recipient-side customs charges are not included in the total and are not zero. The recipient is responsible for them.</Text>}
    <Text>Delivery costs depend on destination, package weight and dimensions. The total is the same for every payment method we may later approve; no payment-specific surcharge is added.</Text>
    <Text style={muted}>Online payment is not currently available for delivery quotes. Reply to this email to accept or ask questions, and our team will follow up. Do not send payment until we confirm the next step.</Text>
  </Container></Body></Html>;
}
export const template = { component: QuoteReady, subject: (d: Record<string, any>) => `Your delivery quote ${d["reference"] ?? ""} — JAV Wireless`, displayName: "Final international shipping quote", previewData: { name: "Jane", reference: "IQ-1", merchandiseService: "$110.00", transport: "$45.00", dutiesPayer: "DAP", total: "$155.00", expiresAt: "December 10, 2026", items: "1 × Example product" } } satisfies TemplateEntry;
const main = { backgroundColor: "#ffffff", fontFamily: "Arial, sans-serif", color: "#1f2937" };
const container = { padding: "24px", maxWidth: "560px" };
const heading = { color: "#0b1f44", fontSize: "22px" };
const box = { borderTop: "1px solid #e5e7eb", borderBottom: "1px solid #e5e7eb", padding: "8px 0" };
const muted = { color: "#6b7280", fontSize: "12px", marginTop: "24px" };
