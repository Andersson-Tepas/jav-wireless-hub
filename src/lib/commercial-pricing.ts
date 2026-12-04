import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { grossUpTarget } from './payment-fees';
export const pricingSchema = z.object({ enabled: z.boolean(), stripe_rate: z.number().min(0).max(0.19999), stripe_fixed: z.number().min(0), paypal_rate: z.number().min(0).max(0.19999), paypal_fixed: z.number().min(0) });
export type CommercialPricing = z.infer<typeof pricingSchema>;
export function commonRetailPrice(base: number, config: CommercialPricing) {
  return config.enabled ? Math.max(grossUpTarget(base, { percent: config.stripe_rate, fixed: config.stripe_fixed }), grossUpTarget(base, { percent: config.paypal_rate, fixed: config.paypal_fixed })) : base;
}
export async function readCommercialPricing() {
  const { data, error } = await supabase.rpc('public_commercial_pricing');
  if (error) throw new Error('Could not load current retail pricing');
  return pricingSchema.parse(data);
}
