import { createHash } from "node:crypto";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import type { InternationalQuoteInput, QuoteReviewInput } from "./international-quote.schemas";
import { selectionLabel } from "./variants";

const submissionResult = z.object({ id: z.string().uuid(), reference: z.string(), status: z.string(), reused: z.boolean(), merchandise_subtotal: z.coerce.number() });
const reviewResult = z.object({
  quote: z.object({ id: z.string().uuid(), reference: z.string(), customer_name: z.string(), email: z.string(), status: z.string(), quote_scope: z.string(), merchandise_service_total: z.coerce.number().nullable(), transport_cost: z.coerce.number().nullable(), duties_taxes: z.coerce.number().nullable(), brokerage_insurance: z.coerce.number().nullable(), duties_payer: z.string().nullable(), final_total: z.coerce.number().nullable(), quote_expires_at: z.string().nullable() }),
  items: z.array(z.object({ name: z.string(), quantity: z.number(), color_snapshot: z.string().nullable(), storage_snapshot: z.string().nullable() })),
});
type AuthContext = { supabase: SupabaseClient<Database>; userId: string };

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, canonical(child)]));
  return value;
}
function fingerprint(data: InternationalQuoteInput) {
  const normalized = { ...data, items: [...data.items].sort((a, b) => `${a.id}:${a.variant_id ?? ""}`.localeCompare(`${b.id}:${b.variant_id ?? ""}`)) };
  return createHash("sha256").update(JSON.stringify(canonical(normalized))).digest("hex");
}
const itemText = (items: { name: string; quantity: number; color_snapshot?: string | null; storage_snapshot?: string | null }[]) => items.map((item) => `${item.quantity} x ${item.name}${selectionLabel(item) ? ` - ${selectionLabel(item)}` : ""}`).join("; ");

export async function submitInternationalQuoteCore(data: InternationalQuoteInput) {
  if (data.quote_scope === "domestic") {
    const { assertCommonPricingActive } = await import("./commerce.server");
    await assertCommonPricingActive();
  }
  const { data: raw, error } = await supabaseAdmin.rpc("submit_international_quote", { _input: data, _fingerprint: fingerprint(data) });
  if (error || !raw) throw new Error(error?.message ?? "Could not submit the international quote request");
  const result = submissionResult.parse(raw);
  let confirmationSent = false;
  if (!result.reused) {
    const { data: items, error: itemsError } = await supabaseAdmin.from("international_shipping_quote_items").select("name,quantity,color_snapshot,storage_snapshot").eq("quote_id", result.id);
    if (itemsError) throw new Error("Quote saved, but its items could not be loaded for confirmation");
    const summary = itemText(items ?? []);
    const { sendTemplateEmail } = await import("./email-templates/send-email");
    try {
      await sendTemplateEmail("form-submission", "javwireless5@gmail.com", { templateData: { formName: data.quote_scope === "domestic" ? "U.S. delivery quote" : "International product quote", reference: result.reference, fields: [
        { label: "Customer", value: `${data.customer_name} | ${data.email} | ${data.phone}` },
        { label: "Recipient", value: `${data.recipient_name} | ${data.recipient_phone}` },
        { label: "Destination", value: `${data.street_address}, ${data.address_line2 ?? ""}, ${data.city}, ${data.region} ${data.postal_code}, ${data.destination_country}` },
        { label: "Items", value: summary },
        { label: "Server merchandise subtotal", value: `$${result.merchandise_subtotal.toFixed(2)} USD` },
        { label: "Payment / inventory", value: "No payment collected; no inventory reserved" },
      ] }, idempotencyKey: `international-quote-staff-${result.reference}` });
    } catch (emailError) {
      console.error("International quote staff email failed", emailError instanceof Error ? emailError.message : "Unknown email error");
    }
    try {
      await sendTemplateEmail("international-quote-confirmation", data.email, { templateData: { name: data.customer_name, reference: result.reference, country: data.destination_country, items: summary }, idempotencyKey: `international-quote-confirmation-${result.reference}`, replyTo: "javwireless5@gmail.com" });
      confirmationSent = true;
    } catch (emailError) {
      console.error("International quote customer email failed", emailError instanceof Error ? emailError.message : "Unknown email error");
    }
  }
  return { ...result, confirmationSent };
}

export async function reviewInternationalQuoteCore(context: AuthContext, quoteId: string, review: QuoteReviewInput, finalize: boolean, expectedSubtotal: number | null) {
  const { data: isAdmin, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (roleError || !isAdmin) throw new Error("Forbidden");
  const { data: raw, error } = await context.supabase.rpc("review_international_quote", { _quote_id: quoteId, _input: review, _finalize: finalize, _expected_subtotal: expectedSubtotal ?? 0 });
  if (error || !raw) throw new Error(error?.message ?? "Could not save the quote review");
  const result = reviewResult.parse(raw);
  let customerEmailSent = false;
  if (finalize) {
    try {
      const { sendTemplateEmail } = await import("./email-templates/send-email");
      await sendTemplateEmail("international-quote-ready", result.quote.email, { templateData: {
        name: result.quote.customer_name, reference: result.quote.reference, items: itemText(result.items), scope: result.quote.quote_scope,
        merchandiseService: `$${Number(result.quote.merchandise_service_total).toFixed(2)}`,
        transport: `$${Number(result.quote.transport_cost).toFixed(2)}`,
        duties: result.quote.duties_taxes === null ? "" : `$${Number(result.quote.duties_taxes).toFixed(2)}`,
        brokerage: result.quote.brokerage_insurance === null ? "" : `$${Number(result.quote.brokerage_insurance).toFixed(2)}`,
        dutiesPayer: result.quote.duties_payer ?? "DAP",
        total: `$${Number(result.quote.final_total).toFixed(2)}`,
        expiresAt: result.quote.quote_expires_at ? new Date(result.quote.quote_expires_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC" : "",
      }, idempotencyKey: `international-quote-ready-${result.quote.reference}`, replyTo: "javwireless5@gmail.com" });
      customerEmailSent = true;
    } catch (emailError) {
      console.error("Final international quote email failed", emailError instanceof Error ? emailError.message : "Unknown email error");
    }
  }
  return { ...result, customerEmailSent };
}
