import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProductCard, ProductDialog } from "@/components/product-catalog";
import { CheckoutProcessingInfo } from "@/components/checkout-processing-info";
import { CartProvider } from "@/lib/cart";
import { originalUnitPrice, summarizeCartPricing } from "@/lib/commercial-pricing";
import { DEFAULT_DOMESTIC_PROCESSOR_RATES, estimateCheckoutProcessingCost, parsePublicDomesticRates } from "@/lib/payment-fees";
import type { Product } from "@/lib/catalog";
import { summarizeProductPricing } from "@/lib/variants";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Samsung Galaxy S23+",
    brand: "Samsung",
    model: "S23+",
    category_id: "telefonos",
    capacity: "512 GB",
    price: 630,
    old_price: null,
    stock: 4,
    image: "phone-graphite",
    colors: [],
    description: "Unlocked smartphone",
    features: [],
    specs: [],
    financing: null,
    is_featured: false,
    is_offer: false,
    is_new: false,
    is_bestseller: false,
    active: true,
    archived_at: null,
    color_variants_enabled: false,
    storage_variants_enabled: false,
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("original domestic merchandise pricing", () => {
  it("reconciles a previously adjusted $653.29 cart line to its original $630 price", () => {
    const stale = { price: 653.29, base_price: 630, quantity: 1 };
    expect(originalUnitPrice(stale)).toBe(630);
    expect(summarizeCartPricing([stale])).toEqual({ merchandiseSubtotal: 630, grandTotal: 630 });
  });

  it("sums original prices in exact cents across multiple items and quantities", () => {
    const summary = summarizeCartPricing([
      { price: 653.29, base_price: 630, quantity: 2 },
      { price: 104.13, base_price: 100, quantity: 3 },
    ]);
    expect(summary).toEqual({ merchandiseSubtotal: 1560, grandTotal: 1560 });
  });

  it("preserves variant overrides and promotion old-price rules without gross-up", () => {
    const product = { price: 500, old_price: 600, color_variants_enabled: true, storage_variants_enabled: true };
    const range = summarizeProductPricing(product, [
      { active: true, stock: 2, price_override: 630 },
      { active: true, stock: 3, price_override: null },
    ]);
    expect(range).toMatchObject({ minPrice: 500, maxPrice: 630, displayPrice: 500, hasRange: true, showOldPrice: false });

    const promotion = summarizeProductPricing({ ...product, color_variants_enabled: false, storage_variants_enabled: false });
    expect(promotion).toMatchObject({ displayPrice: 500, showOldPrice: true });
  });

  it("renders only the original $630 price, with no public adjustment or processor-fee wording", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <CartProvider>
          <ProductCard product={makeProduct()} onOpen={() => {}} />
          <ProductDialog product={makeProduct()} onClose={() => {}} />
        </CartProvider>
      </QueryClientProvider>,
    );

    expect(screen.getAllByText("$630.00").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/\$653\.29/)).toBeNull();
    expect(screen.queryByText(/commercial adjustment|processor fee|Base merchandise|Full unit/i)).toBeNull();
  });
});

describe("checkout processing cost information", () => {
  it("computes $18.57 for Stripe and $22.48 for PayPal on a $630 subtotal without altering Grand total", () => {
    const summary = summarizeCartPricing([{ price: 630, quantity: 1 }]);
    expect(summary.grandTotal).toBe(630);
    expect(estimateCheckoutProcessingCost(summary.merchandiseSubtotal, "card", DEFAULT_DOMESTIC_PROCESSOR_RATES)).toEqual({
      estimated: true,
      fee: 18.57,
      rate: DEFAULT_DOMESTIC_PROCESSOR_RATES.stripe,
    });
    expect(estimateCheckoutProcessingCost(summary.merchandiseSubtotal, "paypal", DEFAULT_DOMESTIC_PROCESSOR_RATES)).toEqual({
      estimated: true,
      fee: 22.48,
      rate: DEFAULT_DOMESTIC_PROCESSOR_RATES.paypal,
    });
  });

  it("recalculates dynamically when quantity changes while keeping Grand total strictly at merchandise subtotal", () => {
    const summary = summarizeCartPricing([{ price: 630, quantity: 2 }]);
    expect(summary).toEqual({ merchandiseSubtotal: 1260, grandTotal: 1260 });
    expect(estimateCheckoutProcessingCost(summary.merchandiseSubtotal, "card").fee).toBe(36.84);
    expect(estimateCheckoutProcessingCost(summary.merchandiseSubtotal, "paypal").fee).toBe(44.46);
  });

  it("marks Zelle as bank-dependent and not estimated", () => {
    expect(estimateCheckoutProcessingCost(630, "zelle")).toEqual({ estimated: false, fee: null, rate: null });
    const { rerender } = render(<CheckoutProcessingInfo subtotal={630} paymentMethod="card" />);
    expect(screen.getByText("Debit/credit card")).toBeTruthy();
    expect(screen.getByText("Estimated processing cost (paid by JAV Wireless)")).toBeTruthy();
    expect(screen.getByText("$18.57")).toBeTruthy();
    expect(screen.getByText("No additional charge to you.")).toBeTruthy();

    rerender(<CheckoutProcessingInfo subtotal={630} paymentMethod="paypal" />);
    expect(screen.getByText("PayPal")).toBeTruthy();
    expect(screen.getByText("$22.48")).toBeTruthy();
    expect(screen.getByText("No additional charge to you.")).toBeTruthy();

    rerender(<CheckoutProcessingInfo subtotal={630} paymentMethod="zelle" />);
    expect(screen.getByText("Zelle")).toBeTruthy();
    expect(screen.getByText("Not estimated (depends on bank)")).toBeTruthy();
    expect(screen.getByText("No additional charge to you.")).toBeTruthy();
  });

  it("parses only non-sensitive domestic standard rates and falls back safely on invalid input", () => {
    expect(parsePublicDomesticRates({ stripe_rate: 0.029, stripe_fixed: 0.3, paypal_rate: 0.0349, paypal_fixed: 0.49, admin_secret: "ignored" })).toEqual(
      DEFAULT_DOMESTIC_PROCESSOR_RATES,
    );
    expect(parsePublicDomesticRates(null)).toEqual(DEFAULT_DOMESTIC_PROCESSOR_RATES);
  });
});
