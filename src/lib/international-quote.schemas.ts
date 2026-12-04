import { z } from "zod";
import { isCountry } from "./currency-reference";

const isoCountry = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Use a two-letter ISO country code").refine(isCountry, "Select a valid ISO country");
const moneyValue = z.number().finite().min(0).max(10_000_000).multipleOf(0.01);

export const packageSchema = z.object({
  weight: z.number().finite().positive().max(10000).nullable(), weight_unit: z.enum(["lb", "kg"]),
  length: z.number().finite().positive().max(10000).nullable(), width: z.number().finite().positive().max(10000).nullable(), height: z.number().finite().positive().max(10000).nullable(), dimension_unit: z.enum(["in", "cm"]),
  dimensional_weight: z.number().finite().positive().max(1000000).nullable().optional(),
  billable_weight: z.number().finite().positive().max(1000000).nullable().optional(),
}).strict();
export const deliveryDetailsSchema = z.object({ measured_package: packageSchema.nullable(), carrier: z.string().trim().max(100), carrier_service: z.string().trim().max(100), tracking_number: z.string().trim().max(150), insurance_cost: moneyValue.nullable(), sales_tax: moneyValue.nullable(), complete_price_reviewed: z.boolean() }).strict();
export const internationalQuoteSchema = z.object({
  checkout_key: z.string().uuid(),
  quote_scope: z.enum(["domestic", "international"]).default("international"),
  package_details: packageSchema.optional(),
  customer_name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().min(7).max(30),
  recipient_name: z.string().trim().min(2).max(100),
  recipient_phone: z.string().trim().min(7).max(30),
  destination_country: isoCountry,
  region: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(100),
  postal_code: z.string().trim().min(2).max(20),
  street_address: z.string().trim().min(5).max(300),
  address_line2: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(500).optional(),
  items: z.array(z.object({
    id: z.string().uuid(),
    variant_id: z.string().uuid().nullable().optional(),
    quantity: z.number().int().min(1).max(50),
  })).min(1).max(50),
}).strict().refine(d => d.quote_scope !== "domestic" || d.destination_country === "US", "Domestic delivery quotes require United States");

export const quoteReviewSchema = z.object({
  transport_cost: moneyValue.nullable(),
  duties_taxes: moneyValue.nullable(),
  brokerage_insurance: moneyValue.nullable(),
  duties_payer: z.enum(["DDP", "DAP"]).nullable(),
  payment_country: isoCountry.nullable(),
  quote_expires_at: z.string().datetime().nullable(),
  admin_notes: z.string().trim().max(2000),
  review_checklist: z.object({
    sanctions_export: z.boolean(),
    carrier_restrictions: z.boolean(),
    restricted_goods: z.boolean(),
    destination_review: z.boolean(),
  }).strict(),
}).strict().superRefine((value, ctx) => {
  if (value.duties_payer === "DDP" && value.duties_taxes === null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["duties_taxes"], message: "DDP requires actual duties and taxes" });
  }
});

export const finalizeQuoteSchema = z.object({
  quote_id: z.string().uuid(),
  expected_subtotal: moneyValue,
  review: quoteReviewSchema,
}).strict();

export type InternationalQuoteInput = z.infer<typeof internationalQuoteSchema>;
export type QuoteReviewInput = z.infer<typeof quoteReviewSchema>;
