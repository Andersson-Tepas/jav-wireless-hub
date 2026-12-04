import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { deliveryDetailsSchema, finalizeQuoteSchema, internationalQuoteSchema, quoteReviewSchema } from "./international-quote.schemas";
import { z } from "zod";

export const submitInternationalQuote = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => internationalQuoteSchema.parse(data))
  .handler(async ({ data }) => (await import("./international-quote.server")).submitInternationalQuoteCore(data));

export const saveInternationalQuoteReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ quote_id: z.string().uuid(), review: quoteReviewSchema }).strict().parse(data))
  .handler(async ({ data, context }) => (await import("./international-quote.server")).reviewInternationalQuoteCore(context, data.quote_id, data.review, false, null));

export const finalizeInternationalQuote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => finalizeQuoteSchema.parse(data))
  .handler(async ({ data, context }) => (await import("./international-quote.server")).reviewInternationalQuoteCore(context, data.quote_id, data.review, true, data.expected_subtotal));

export const saveDeliveryQuoteDetails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ quote_id: z.string().uuid(), details: deliveryDetailsSchema }).strict().parse(data))
  .handler(async ({ data, context }) => {
    const { data: admin, error: roleError } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (roleError || !admin) throw new Error("Forbidden");
    const { error } = await context.supabase.rpc("save_delivery_quote_details", { _quote_id: data.quote_id, _details: data.details });
    if (error) throw new Error(error.message);
    return { saved: true };
  });
