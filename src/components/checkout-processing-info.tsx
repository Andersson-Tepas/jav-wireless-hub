import { money } from "@/lib/cart";
import {
  DEFAULT_DOMESTIC_PROCESSOR_RATES,
  estimateCheckoutProcessingCost,
  type DomesticProcessorRates,
} from "@/lib/payment-fees";
import { paymentLabels } from "@/lib/site-data";

export function CheckoutProcessingInfo({
  subtotal,
  paymentMethod,
  rates = DEFAULT_DOMESTIC_PROCESSOR_RATES,
}: {
  subtotal: number;
  paymentMethod: string;
  rates?: DomesticProcessorRates;
}) {
  const estimate = estimateCheckoutProcessingCost(subtotal, paymentMethod, rates);
  const methodLabel = paymentLabels[paymentMethod] ?? paymentMethod;

  return (
    <div className="mt-3 space-y-1.5 border-t border-border pt-3 text-sm" data-testid="checkout-processing-info">
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">Payment method</span>
        <span className="font-semibold">{methodLabel}</span>
      </div>
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">Estimated processing cost (paid by JAV Wireless)</span>
        <span className={`text-right font-semibold ${estimate.estimated ? "shrink-0" : "max-w-[150px]"}`}>
          {estimate.estimated ? money(estimate.fee) : "Not estimated (depends on bank)"}
        </span>
      </div>
      <p className="text-xs font-medium text-foreground">No additional charge to you.</p>
      <p className="text-xs text-muted-foreground">
        {estimate.estimated
          ? "Based on standard U.S. domestic rates; actual merchant fees may vary by card country or currency conversion."
          : "Merchant fees for Zelle depend on the bank and are not estimated here."}
      </p>
    </div>
  );
}