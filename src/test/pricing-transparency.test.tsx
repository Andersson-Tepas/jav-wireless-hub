import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProductCard, ProductDialog } from "@/components/product-catalog";
import { CheckoutProcessingInfo } from "@/components/checkout-processing-info";
import { CartProvider } from "@/lib/cart";
import { commonRetailPrice, originalUnitPrice, summarizeCartPricing } from "@/lib/commercial-pricing";
import { DEFAULT_DOMESTIC_PROCESSOR_RATES, estimateCheckoutProcessingCost, grossUpTarget, parsePublicDomesticRates } from "@/lib/payment-fees";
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
    price: 653.29,
    base_price: 630,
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

describe("one common domestic selling price", () => {
  it("uses the larger Stripe/PayPal gross-up target once: $630 becomes $653.29", () => {
    expect(grossUpTarget(630, DEFAULT_DOMESTIC_PROCESSOR_RATES.stripe)).toBe(649.13);
    expect(grossUpTarget(630, DEFAULT_DOMESTIC_PROCESSOR_RATES.paypal)).toBe(653.29);
    expect(commonRetailPrice(630)).toBe(653.29);
  });

  it("separates the $630 base from the included $23.29 adjustment without changing the payable total", () => {
    const item = { price: 653.29, base_price: 630, quantity: 1 };
    expect(originalUnitPrice(item)).toBe(630);
    expect(summarizeCartPricing([item])).toEqual({ baseSubtotal: 630, adjustment: 23.29, grandTotal: 653.29, hasAdjustment: true });
  });

  it("sums per-unit common prices in exact cents across multiple items and quantities", () => {
    const summary = summarizeCartPricing([
      { price: 653.29, base_price: 630, quantity: 2 },
      { price: 104.13, base_price: 100, quantity: 1 },
    ]);
    expect(summary).toEqual({ baseSubtotal: 1360, adjustment: 50.71, grandTotal: 1410.71, hasAdjustment: true });
  });

  it("reconciles a stale base-only $630 line to the same common $653.29 price", () => {
    const stale = { price: 630, quantity: 1 };
    expect(commonRetailPrice(originalUnitPrice(stale))).toBe(653.29);
  });

  it("preserves variant overrides and genuine promotion old-price rules", () => {
    const product = { price: commonRetailPrice(500), base_price: 500, old_price: commonRetailPrice(600), color_variants_enabled: true, storage_variants_enabled: true };
    const range = summarizeProductPricing(product, [
      { active: true, stock: 2, price_override: 653.29, base_price_override: 630 },
      { active: true, stock: 3, price_override: null, base_price_override: null },
    ]);
    expect(range).toMatchObject({ minPrice: 518.59, maxPrice: 653.29, baseMinPrice: 500, baseMaxPrice: 630, hasRange: true, showOldPrice: false, hasCommercialAdjustment: true });

    const promotion = summarizeProductPricing({ ...product, color_variants_enabled: false, storage_variants_enabled: false });
    expect(promotion).toMatchObject({ displayPrice: 518.59, baseDisplayPrice: 500, showOldPrice: true, hasCommercialAdjustment: true });
  });

  it("prominently renders $653.29 with the $630 base and $23.29 included adjustment", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <CartProvider>
          <ProductCard product={makeProduct()} onOpen={() => {}} />
          <ProductDialog product={makeProduct()} onClose={() => {}} />
        </CartProvider>
      </QueryClientProvider>,
    );

    expect(screen.getAllByText("$653.29").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText(/Merchandise base:/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Included commercial adjustment: \$23\.29/)).toBeTruthy();
  });
});

describe("checkout merchant processing information", () => {
  it("estimates costs from the $653.29 payable price while preserving that total for card and PayPal", () => {
    const summary = summarizeCartPricing([{ price: 653.29, base_price: 630, quantity: 1 }]);
    expect(summary.grandTotal).toBe(653.29);
    expect(estimateCheckoutProcessingCost(summary.grandTotal, "card", DEFAULT_DOMESTIC_PROCESSOR_RATES)).toEqual({ estimated: true, fee: 19.25, rate: DEFAULT_DOMESTIC_PROCESSOR_RATES.stripe });
    expect(estimateCheckoutProcessingCost(summary.grandTotal, "paypal", DEFAULT_DOMESTIC_PROCESSOR_RATES)).toEqual({ estimated: true, fee: 23.29, rate: DEFAULT_DOMESTIC_PROCESSOR_RATES.paypal });
  });

  it("recalculates merchant estimates for quantity changes without adding them to Grand total", () => {
    const summary = summarizeCartPricing([{ price: 653.29, base_price: 630, quantity: 2 }]);
    expect(summary).toEqual({ baseSubtotal: 1260, adjustment: 46.58, grandTotal: 1306.58, hasAdjustment: true });
    expect(estimateCheckoutProcessingCost(summary.grandTotal, "card").fee).toBe(38.19);
    expect(estimateCheckoutProcessingCost(summary.grandTotal, "paypal").fee).toBe(46.09);
  });

  it("marks Zelle as bank-dependent and not estimated", () => {
    expect(estimateCheckoutProcessingCost(653.29, "zelle")).toEqual({ estimated: false, fee: null, rate: null });
    const { rerender } = render(<CheckoutProcessingInfo subtotal={653.29} paymentMethod="card" />);
    expect(screen.getByText("$19.25")).toBeTruthy();
    expect(screen.getByText("No additional charge to you.")).toBeTruthy();

    rerender(<CheckoutProcessingInfo subtotal={653.29} paymentMethod="paypal" />);
    expect(screen.getByText("$23.29")).toBeTruthy();

    rerender(<CheckoutProcessingInfo subtotal={653.29} paymentMethod="zelle" />);
    expect(screen.getByText("Not estimated (depends on bank)")).toBeTruthy();
  });

  it("parses only non-sensitive domestic standard rates and falls back safely on invalid input", () => {
    expect(parsePublicDomesticRates({ stripe_rate: 0.029, stripe_fixed: 0.3, paypal_rate: 0.0349, paypal_fixed: 0.49, admin_secret: "ignored" })).toEqual(DEFAULT_DOMESTIC_PROCESSOR_RATES);
    expect(parsePublicDomesticRates(null)).toEqual(DEFAULT_DOMESTIC_PROCESSOR_RATES);
  });
});
