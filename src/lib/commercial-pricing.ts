import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { grossUpTarget } from './payment-fees';
export const pricingSchema = z.object({ enabled: z.boolean(), stripe_rate: z.number().min(0).max(0.19999), stripe_fixed: z.number().min(0), paypal_rate: z.number().min(0).max(0.19999), paypal_fixed: z.number().min(0) });
export type CommercialPricing = z.infer<typeof pricingSchema>;
export function commonRetailPrice(base: number, config: CommercialPricing) {
  return config.enabled ? Math.max(grossUpTarget(base, { percent: config.stripe_rate, fixed: config.stripe_fixed }), grossUpTarget(base, { percent: config.paypal_rate, fixed: config.paypal_fixed })) : base;
}
export type CartPriceLine = { price: number; base_price?: number | null | undefined; quantity: number };
export type CartPricingSummary = { baseSubtotal: number; adjustment: number; grandTotal: number; hasAdjustment: boolean };
export function summarizeCartPricing(items: readonly CartPriceLine[]): CartPricingSummary {
  let baseCents = 0;
  let totalCents = 0;
  for (const item of items) {
    const unitTotalCents = Math.round(Number(item.price) * 100);
    const unitBaseCents = Math.round(Number(item.base_price ?? item.price) * 100);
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
export async function readCommercialPricing() {
  const { data, error } = await supabase.rpc('public_commercial_pricing');
  if (error) throw new Error('Could not load current retail pricing');
  return pricingSchema.parse(data);
}
