import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { feeRate, processorEstimate, type InternationalFeeSettings } from "@/lib/payment-fees";
import { money } from "@/lib/cart";

export function useInternationalQuoteSettings() {
  return useQuery({
    queryKey: ["admin-international-quote-settings"],
    queryFn: async () => {
      const { data, error } = await supabase.from("international_quote_settings").select("*").eq("id", true).single();
      if (error) throw error;
      return data;
    },
  });
}

function EstimateRow({ label, total, rate }: { label: string; total: number; rate: { percent: number; fixed: number } }) {
  const estimate = processorEstimate(total, rate);
  return <tr><td className="p-2 font-semibold">{label}<span className="block text-xs font-normal text-muted-foreground">{(rate.percent * 100).toFixed(2)}% + {money(rate.fixed)}</span></td><td className="p-2">{money(estimate.fee)}</td><td className="p-2">{money(estimate.retained)}</td><td className="p-2">{money(estimate.grossUp)}</td></tr>;
}

export function PaymentFeeEstimator({ settings, total, paymentCountry = "", processor, compact = false }: { settings: InternationalFeeSettings; total: number; paymentCountry?: string; processor?: "stripe" | "paypal"; compact?: boolean }) {
  const processors = processor ? [processor] : ["stripe", "paypal"] as const;
  return <div className={`rounded-lg border border-border bg-surface ${compact ? "p-2" : "p-3"}`}>
    <p className="text-xs font-bold uppercase text-primary">Private processor estimate · not a customer method surcharge</p>
    <p className="mt-1 text-xs text-muted-foreground">Payment country: {paymentCountry ? paymentCountry.toUpperCase() + " (staff-entered; provider confirmation required)" : "Unknown — conservative international instrument estimate"} (separate from shipping destination). USD settlement; actual provider, FX, and account rates may vary. Retained revenue is not guaranteed profit.</p>
    <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[520px] text-xs"><thead className="text-left text-muted-foreground"><tr><th className="p-2">Scenario</th><th className="p-2">Estimated fee</th><th className="p-2">Estimated retained</th><th className="p-2">Gross-up target</th></tr></thead><tbody className="divide-y divide-border">
      {processors.map((name) => <EstimateRow key={name} label={name === "stripe" ? "Stripe hosted checkout" : "PayPal Checkout"} total={total} rate={feeRate(settings, name, paymentCountry)} />)}
      <EstimateRow label="Conservative buffer · not a tariff" total={total} rate={{ percent: settings.conservative_rate, fixed: settings.conservative_fixed }} />
    </tbody></table></div>
    <p className="mt-1 text-xs text-muted-foreground">Gross-up = ceil cents((target + fixed) ÷ (1 − rate)), with cent-rounding verification. Common pricing uses the larger domestic standard target once per unit, never the sum; these private estimates remain distinct from actual settlement fees. Actual settlement fees are separate; USD charges do not automatically require FX.</p>
  </div>;
}
