export type CartPriceLine = { price: number; base_price?: number | null | undefined; quantity: number };

/** Legacy adjusted carts retain their original authoritative merchandise price. */
export function originalUnitPrice(item: Pick<CartPriceLine, "price" | "base_price">): number {
  return Number(item.base_price ?? item.price);
}

export type CartPricingSummary = { merchandiseSubtotal: number; grandTotal: number };

export function summarizeCartPricing(items: readonly CartPriceLine[]): CartPricingSummary {
  let totalCents = 0;
  for (const item of items) {
    totalCents += Math.round(originalUnitPrice(item) * 100) * item.quantity;
  }
  const merchandiseSubtotal = totalCents / 100;
  return { merchandiseSubtotal, grandTotal: merchandiseSubtotal };
}
