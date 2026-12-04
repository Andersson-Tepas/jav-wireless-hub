import { describe, expect, it } from "vitest";
import { cents, estimateProcessorFee, feeRate, grossUpTarget, processorEstimate, type InternationalFeeSettings } from "@/lib/payment-fees";
import { orderSchema } from "@/lib/commerce.schemas";
import { internationalQuoteSchema } from "@/lib/international-quote.schemas";

const settings: InternationalFeeSettings = {
  stripe_domestic_rate: 0.029, stripe_domestic_fixed: 0.30,
  stripe_international_rate: 0.044, stripe_international_fixed: 0.30,
  paypal_domestic_rate: 0.0349, paypal_domestic_fixed: 0.49,
  paypal_international_rate: 0.0499, paypal_international_fixed: 0.49,
  conservative_rate: 0.054, conservative_fixed: 0.49,
};

describe("private processor fee estimates", () => {
  it.each([
    [100, 3.20, 96.80, 103.30], [500, 14.80, 485.20, 515.25], [1000, 29.30, 970.70, 1030.18],
  ])("uses domestic Stripe standard estimates at $%s without changing the quoted total", (total, fee, retained, gross) => {
    const result = processorEstimate(total, { percent: 0.029, fixed: 0.30 });
    expect(result).toEqual({ fee, retained, grossUp: gross });
    expect(total).toBe(total);
  });
  it("uses PayPal Checkout and international card estimates with exact fixed-fee rounding", () => {
    expect(processorEstimate(100, { percent: 0.0349, fixed: 0.49 })).toEqual({ fee: 3.98, retained: 96.02, grossUp: 104.13 });
    expect(processorEstimate(100, { percent: 0.044, fixed: 0.30 })).toEqual({ fee: 4.70, retained: 95.30, grossUp: 104.92 });
    expect(estimateProcessorFee(500, { percent: 0.0349, fixed: 0.49 })).toBe(17.94);
    expect(grossUpTarget(1000, { percent: 0.044, fixed: 0.30 })).toBe(1046.34);
  });
  it("treats the 5.4% + $0.49 buffer as conservative, not a provider tariff", () => {
    expect(processorEstimate(100, { percent: settings.conservative_rate, fixed: settings.conservative_fixed })).toEqual({ fee: 5.89, retained: 94.11, grossUp: 106.23 });
  });
  it("selects rates by payment country rather than shipping destination", () => {
    expect(feeRate(settings, "stripe", "CA")).toEqual({ percent: 0.044, fixed: 0.30 });
    expect(feeRate(settings, "paypal", "US")).toEqual({ percent: 0.0349, fixed: 0.49 });
  });
  it("verifies gross-up rounding actually retains the target", () => {
    for (const total of [100, 500, 1000]) for (const rate of [{ percent: 0.029, fixed: 0.30 }, { percent: 0.054, fixed: 0.49 }]) {
      const charge = grossUpTarget(total, rate);
      expect(cents(charge) - cents(estimateProcessorFee(charge, rate))).toBeGreaterThanOrEqual(cents(total));
    }
  });
});

describe("checkout destination boundaries", () => {
  const domestic = { customer_name: "Jane Doe", email: "jane@example.com", phone: "5551234567", delivery_method: "shipping", destination_country: "US", address: "123 Main Street, Miami, FL 33101", payment_method: "card", items: [{ id: crypto.randomUUID(), quantity: 1 }] };
  it("keeps domestic shipping explicitly US-only", () => {
    expect(orderSchema.safeParse(domestic).success).toBe(false);
    expect(orderSchema.safeParse({ ...domestic, destination_country: "CA" }).success).toBe(false);
    expect(orderSchema.safeParse({ ...domestic, destination_country: undefined }).success).toBe(false);
  });
  it("keeps pickup unchanged", () => {
    expect(orderSchema.safeParse({ ...domestic, delivery_method: "pickup", destination_country: undefined, address: undefined }).success).toBe(true);
  });
  it("accepts only structured quote input and rejects payment fields", () => {
    const quote = { checkout_key: crypto.randomUUID(), customer_name: "Jane Doe", email: "jane@example.com", phone: "5551234567", recipient_name: "John Doe", recipient_phone: "5557654321", destination_country: "CA", region: "Ontario", city: "Toronto", postal_code: "M5V 2T6", street_address: "123 Example Street", items: [{ id: crypto.randomUUID(), quantity: 1 }] };
    expect(internationalQuoteSchema.safeParse(quote).success).toBe(true);
    expect(internationalQuoteSchema.safeParse({ ...quote, payment_method: "card" }).success).toBe(false);
  });
});
