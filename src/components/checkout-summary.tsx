import { Link } from "@tanstack/react-router";
import { Minus, Plus, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { CheckoutProcessingInfo } from "@/components/checkout-processing-info";
import { money, type CartItem } from "@/lib/cart";
import { originalUnitPrice, summarizeCartPricing } from "@/lib/commercial-pricing";
import type { DomesticProcessorRates } from "@/lib/payment-fees";
import { paymentLabels, productImage } from "@/lib/site-data";
import { cartIdentity, selectionLabel } from "@/lib/variants";

type CheckoutSummaryProps = {
  items: CartItem[];
  delivery: "pickup" | "shipping" | "international";
  payment: string;
  domesticRates: DomesticProcessorRates;
  commonPricingReady: boolean | null;
  sending: boolean;
  priceNotice: string;
  error: string;
  onSetQty: (id: string, qty: number) => void;
  onRemove: (id: string) => void;
};

export function CheckoutSummary({
  items,
  delivery,
  payment,
  domesticRates,
  commonPricingReady,
  sending,
  priceNotice,
  error,
  onSetQty,
  onRemove,
}: CheckoutSummaryProps) {
  const summary = summarizeCartPricing(items);
  const isPickup = delivery === "pickup";
  const itemCount = items.reduce((n, i) => n + i.quantity, 0);
  const activationBlocked = delivery !== "international" && commonPricingReady !== true;

  return (
    <aside className="card-soft min-w-0 p-4 sm:p-5 lg:sticky lg:top-24" aria-label="Order summary">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-bold text-primary">Order summary</h2>
        <span className="text-xs font-semibold text-muted-foreground">{itemCount} {itemCount === 1 ? "item" : "items"}</span>
      </div>

      <ul className="mt-3 divide-y divide-border" data-testid="checkout-summary-items">
        {items.map((item) => {
          const key = cartIdentity(item);
          const unitPrice = Number(item.price);
          const basePrice = originalUnitPrice(item);
          const variantText = selectionLabel(item);
          const atMax = item.quantity >= item.stock;
          return (
            <li key={key} className="flex gap-3 py-3 first:pt-1">
              <img
                src={productImage(item.image)}
                alt={item.name}
                width={56}
                height={56}
                className="size-14 shrink-0 rounded-md bg-surface object-contain object-center p-1"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="truncate text-sm font-bold text-foreground">{item.name}</p>
                  <span className="shrink-0 text-sm font-bold text-primary">{money(unitPrice * item.quantity)}</span>
                </div>
                {variantText && <p className="truncate text-xs text-muted-foreground">{variantText}</p>}
                <p className="text-xs text-muted-foreground">{money(unitPrice)} each</p>
                {basePrice < unitPrice && <p className="text-[11px] text-muted-foreground">Merchandise base: {money(basePrice)} each · adjustment included</p>}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center rounded-md border border-border bg-background">
                    <button
                      type="button"
                      className="grid size-8 place-items-center text-foreground hover:text-primary disabled:opacity-40"
                      onClick={() => onSetQty(key, item.quantity - 1)}
                      disabled={item.quantity <= 1}
                      aria-label={`Decrease quantity for ${item.name}`}
                    >
                      <Minus className="size-3.5" />
                    </button>
                    <span className="min-w-7 text-center text-xs font-bold" aria-live="polite">{item.quantity}</span>
                    <button
                      type="button"
                      className="grid size-8 place-items-center text-foreground hover:text-primary disabled:opacity-40"
                      onClick={() => onSetQty(key, item.quantity + 1)}
                      disabled={atMax}
                      aria-label={`Increase quantity for ${item.name}`}
                    >
                      <Plus className="size-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemove(key)}
                    className="inline-flex h-8 items-center gap-1 rounded px-1.5 text-xs font-semibold text-muted-foreground hover:text-destructive"
                    aria-label={`Remove ${item.name}`}
                  >
                    <Trash2 className="size-3.5" />
                    Remove
                  </button>
                </div>
                {atMax && item.stock > 0 && <p className="mt-1 text-[11px] text-muted-foreground">Max available stock: {item.stock}</p>}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-2 space-y-2 border-t border-border pt-3 text-sm">
        <div className="flex justify-between gap-3">
          <span className="text-muted-foreground">Merchandise base subtotal</span>
          <span className="font-semibold">{money(summary.baseSubtotal)}</span>
        </div>
        {summary.hasAdjustment && (
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Included commercial price adjustment</span>
            <span className="font-semibold">{money(summary.adjustment)}</span>
          </div>
        )}
      </div>

      {isPickup && <CheckoutProcessingInfo subtotal={summary.grandTotal} paymentMethod={payment} rates={domesticRates} />}

      <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-border pt-3">
        <span className="text-sm font-bold text-foreground">
          {isPickup ? "Grand total" : "Merchandise subtotal — delivery not included"}
        </span>
        <span className="shrink-0 text-xl font-bold text-primary" data-testid="checkout-grand-total">{money(summary.grandTotal)}</span>
      </div>

      {summary.hasAdjustment && (
        <p className="mt-2 text-xs text-muted-foreground">
          The adjustment is already included in each item’s ordinary selling price, so the total is the same for card, PayPal, and Zelle. It is not a tax, handling fee, or payment-method surcharge; per-unit commercial pricing is not an actual per-order processor fee.
        </p>
      )}

      {isPickup ? (
        <p className="mt-2 text-xs font-semibold text-foreground">
          {paymentLabels[payment]} · Final merchandise/pickup amount: {money(summary.grandTotal)} USD
        </p>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">
          Quote request only — no payment collected and no inventory reserved today. Shipping and import duties/taxes are excluded until we confirm your final quote.{delivery === "international" ? " International merchandise markup and the final payable amount are confirmed separately; no additional gross-up is applied here." : ""}
        </p>
      )}

      {activationBlocked && (
        <p role="status" className="mt-3 rounded-md border border-primary/30 bg-primary/5 p-2.5 text-xs font-medium text-primary" data-testid="pricing-activation-notice">
          {commonPricingReady === null ? "Checking secure checkout pricing…" : "Paid pickup and U.S. delivery quotes are paused until the reviewed server pricing update is applied. No order, quote, or payment will be created."}
        </p>
      )}
      {priceNotice && (
        <p role="status" className="mt-3 rounded-md border border-primary/30 bg-primary/5 p-2.5 text-xs font-medium text-primary">
          {priceNotice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-xs font-semibold text-destructive">
          {error}
        </p>
      )}

      <Button type="submit" variant="accent" className="mt-4 h-11 w-full text-sm font-bold" disabled={sending || activationBlocked}>
        {sending ? "Processing..." : isPickup ? "Confirm and pay" : "Request delivery quote"}
      </Button>
      <Link to="/productos" className={`${buttonVariants({ variant: "outline" })} mt-2 h-10 w-full text-sm`}>
        Continue shopping
      </Link>
    </aside>
  );
}
