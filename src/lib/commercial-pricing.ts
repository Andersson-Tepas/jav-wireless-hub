import { DEFAULT_DOMESTIC_PROCESSOR_RATES, grossUpTarget, type DomesticProcessorRates } from "./payment-fees";

/** One ordinary selling price for every payment method; stored merchandise bases never change. */
export function commonRetailPrice(base: number, rates: DomesticProcessorRates = DEFAULT_DOMESTIC_PROCESSOR_RATES): number {
  return Math.max(grossUpTarget(base, rates.stripe), grossUpTarget(base, rates.paypal));
}

export type CartPriceLine = { price: number; base_price?: number | null | undefined; quantity: number };

export function originalUnitPrice(item: Pick<CartPriceLine, "price" | "base_price">): number {
  return Number(item.base_price ?? item.price);
}

export type CartPricingSummary = { baseSubtotal: number; adjustment: number; grandTotal: number; hasAdjustment: boolean };

export function summarizeCartPricing(items: readonly CartPriceLine[]): CartPricingSummary {
  let baseCents = 0;
  let totalCents = 0;
  for (const item of items) {
    const unitTotalCents = Math.round(Number(item.price) * 100);
    const unitBaseCents = Math.round(originalUnitPrice(item) * 100);
    baseCents += unitBaseCents * item.quantity;
    totalCents += unitTotalCents * item.quantity;
  }
  const adjustmentCents = Math.max(0, totalCents - baseCents);
  return { baseSubtotal: baseCents / 100, adjustment: adjustmentCents / 100, grandTotal: totalCents / 100, hasAdjustment: adjustmentCents > 0 };
}

export function unitCommercialAdjustment(price: number, basePrice?: number | null): number {
  if (basePrice === null || basePrice === undefined) return 0;
  const diffCents = Math.round(Number(price) * 100) - Math.round(Number(basePrice) * 100);
  return diffCents > 0 ? diffCents / 100 : 0;
}
