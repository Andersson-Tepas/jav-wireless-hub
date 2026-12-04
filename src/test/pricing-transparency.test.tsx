import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProductCard, ProductDialog } from "@/components/product-catalog";
import { CartProvider } from "@/lib/cart";
import { commonRetailPrice, summarizeCartPricing, unitCommercialAdjustment, type CommercialPricing } from "@/lib/commercial-pricing";
import type { Product } from "@/lib/catalog";
import { summarizeProductPricing } from "@/lib/variants";

const enabledConfig: CommercialPricing = {
  enabled: true,
  stripe_rate: 0.029,
  stripe_fixed: 0.30,
  paypal_rate: 0.0349,
  paypal_fixed: 0.49,
};
const disabledConfig: CommercialPricing = { ...enabledConfig, enabled: false };

function makeProduct(overrides: Partial<Product> = {}): Product {
  const base = overrides.base_price ?? 630;
  const price = overrides.price ?? commonRetailPrice(base, enabledConfig);
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Samsung Galaxy S23+",
    brand: "Samsung",
    model: "S23+",
    category_id: "telefonos",
    capacity: "512 GB",
    price,
    base_price: base,
    common_pricing_enabled: price > base,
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

describe("pricing transparency breakdown", () => {
  it("computes $630 variant -> $653.29 with configured rates (toggle ON) and $630 with toggle OFF", () => {
    const effectiveOn = commonRetailPrice(630, enabledConfig);
    const effectiveOff = commonRetailPrice(630, disabledConfig);

    expect(effectiveOn).toBe(653.29);
    expect(effectiveOff).toBe(630);

    const onSummary = summarizeCartPricing([{ base_price: 630, price: effectiveOn, quantity: 1 }]);
    expect(onSummary).toEqual({
      baseSubtotal: 630,
      adjustment: 23.29,
      grandTotal: 653.29,
      hasAdjustment: true,
    });

    const offSummary = summarizeCartPricing([{ base_price: 630, price: effectiveOff, quantity: 1 }]);
    expect(offSummary).toEqual({
      baseSubtotal: 630,
      adjustment: 0,
      grandTotal: 630,
      hasAdjustment: false,
    });
  });

  it("sums multiple items and quantities accurately in cents without double gross-up", () => {
    const p1 = commonRetailPrice(630, enabledConfig); // 653.29
    const p2 = commonRetailPrice(100, enabledConfig); // 104.13
    const summary = summarizeCartPricing([
      { base_price: 630, price: p1, quantity: 2 },
      { base_price: 100, price: p2, quantity: 3 },
    ]);

    expect(summary.baseSubtotal).toBe(1560);
    expect(summary.grandTotal).toBe(1618.97);
    expect(summary.adjustment).toBe(58.97);
    expect(Math.round((summary.baseSubtotal + summary.adjustment) * 100)).toBe(Math.round(summary.grandTotal * 100));
    expect(summary.hasAdjustment).toBe(true);
    // Never gross-up an already-effective price again
    expect(unitCommercialAdjustment(p1, 630)).toBe(23.29);
    expect(commonRetailPrice(p1, enabledConfig)).toBeGreaterThan(p1);
  });

  it("handles stale cart items missing base_price safely until revalidated", () => {
    const stale = summarizeCartPricing([{ price: 653.29, quantity: 1 }]);
    expect(stale).toEqual({
      baseSubtotal: 653.29,
      adjustment: 0,
      grandTotal: 653.29,
      hasAdjustment: false,
    });
    const revalidated = summarizeCartPricing([{ price: 653.29, base_price: 630, quantity: 1 }]);
    expect(revalidated.adjustment).toBe(23.29);
    expect(revalidated.grandTotal).toBe(653.29);
  });

  it("preserves variant price_override base/effective pricing and promotions old_price", () => {
    const baseProduct = {
      price: commonRetailPrice(500, enabledConfig),
      base_price: 500,
      old_price: commonRetailPrice(600, enabledConfig),
      color_variants_enabled: true,
      storage_variants_enabled: true,
    };
    const variants = [
      { active: true, stock: 2, price_override: commonRetailPrice(630, enabledConfig), base_price_override: 630 },
      { active: true, stock: 3, price_override: null, base_price_override: null },
    ];
    const rangeSummary = summarizeProductPricing(baseProduct, variants);
    expect(rangeSummary.hasRange).toBe(true);
    expect(rangeSummary.minPrice).toBe(518.59);
    expect(rangeSummary.maxPrice).toBe(653.29);
    expect(rangeSummary.baseMinPrice).toBe(500);
    expect(rangeSummary.baseMaxPrice).toBe(630);
    expect(rangeSummary.hasCommercialAdjustment).toBe(true);
    expect(rangeSummary.showOldPrice).toBe(false);

    const nonVariantPromo = summarizeProductPricing({
      price: commonRetailPrice(500, enabledConfig),
      base_price: 500,
      old_price: commonRetailPrice(600, enabledConfig),
      color_variants_enabled: false,
      storage_variants_enabled: false,
    });
    expect(nonVariantPromo.showOldPrice).toBe(true);
    expect(nonVariantPromo.displayPrice).toBe(518.59);
    expect(nonVariantPromo.baseDisplayPrice).toBe(500);
  });

  it("renders full payable price and base merchandise component on ProductCard and ProductDialog when enabled, and hides adjustment when disabled", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const enabledProduct = makeProduct({ base_price: 630, price: commonRetailPrice(630, enabledConfig) });
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <CartProvider>
          <ProductCard product={enabledProduct} onOpen={() => {}} />
          <ProductDialog product={enabledProduct} onClose={() => {}} />
        </CartProvider>
      </QueryClientProvider>,
    );

    expect(screen.getAllByText("$653.29").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Base merchandise: $630.00")).toBeTruthy();
    expect(screen.getByText("Base merchandise: $630.00 · Included commercial adjustment: $23.29")).toBeTruthy();
    unmount();

    const disabledProduct = makeProduct({ base_price: 630, price: 630, common_pricing_enabled: false });
    render(
      <QueryClientProvider client={client}>
        <CartProvider>
          <ProductCard product={disabledProduct} onOpen={() => {}} />
          <ProductDialog product={disabledProduct} onClose={() => {}} />
        </CartProvider>
      </QueryClientProvider>,
    );
    expect(screen.getAllByText("$630.00").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/Base merchandise:/)).toBeNull();
    expect(screen.queryByText(/Included commercial adjustment/)).toBeNull();
  });
});