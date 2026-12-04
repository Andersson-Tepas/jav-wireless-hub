import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Minus, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { PageIntro } from "@/components/site-shell";
import { revalidateCartItems } from "@/lib/commerce.functions";
import { summarizeCartPricing, unitCommercialAdjustment } from "@/lib/commercial-pricing";
import { cartIdentity, selectionLabel } from "@/lib/variants";
import { money, useCart } from "@/lib/cart";
import { productImage } from "@/lib/site-data";

export const Route = createFileRoute("/carrito")({
  staticData: { sitemap: false },
  head: () => ({ meta: [{ title: "Shopping Cart — JAV Wireless" }, { name: "description", content: "Review the items in your cart and proceed to checkout." }, { property: "og:title", content: "Cart — JAV Wireless" }, { property: "og:description", content: "Your JAV Wireless shopping cart." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: CartPage,
});

function CartPage() {
  const { items, setQty, remove, syncItems } = useCart();
  const checkPrices = useServerFn(revalidateCartItems);
  const [priceNotice, setPriceNotice] = useState("");
  const itemKey = items.map((i) => `${cartIdentity(i)}:${i.price}`).join("|");
  const summary = summarizeCartPricing(items);

  useEffect(() => {
    if (!items.length) return;
    let cancelled = false;
    void checkPrices({ data: { items: items.map((i) => ({ id: i.id, variant_id: i.variant_id ?? null })) } })
      .then((fresh) => {
        if (cancelled) return;
        const byKey = new Map(fresh.map((f) => [cartIdentity(f), f]));
        let changed = false;
        let hydratedBase = false;
        syncItems((prev) =>
          prev.map((item) => {
            const latest = byKey.get(cartIdentity(item));
            if (!latest || latest.price === null) return item;
            const nextBase = latest.base_price ?? latest.price;
            const baseChanged = item.base_price !== nextBase;
            if (latest.price !== item.price || latest.stock !== item.stock) {
              changed = true;
              return {
                ...item,
                price: latest.price,
                base_price: nextBase,
                stock: latest.stock,
                quantity: latest.stock > 0 ? Math.min(item.quantity, latest.stock) : item.quantity,
              };
            }
            if (baseChanged) {
              hydratedBase = true;
              return { ...item, base_price: nextBase };
            }
            return item;
          }),
        );
        void hydratedBase;
        if (changed) setPriceNotice("One or more item prices or stock quantities were updated to reflect current store pricing.");
      })
      .catch(() => { /* keep existing cart display if check fails */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemKey]);

  return (
    <>
      <PageIntro eyebrow="Cart" title="Your cart" description="Update quantities or remove products before checkout." />
      <section className="section-pad"><div className="container-page">
        {priceNotice && <p role="status" className="mb-4 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm font-medium text-primary">{priceNotice}</p>}
        {!items.length ? (
          <div className="mx-auto max-w-md text-center"><ShoppingCart className="mx-auto size-12 text-muted-foreground" /><p className="mt-4 text-lg font-semibold">Your cart is empty</p><Link to="/productos" className={`${buttonVariants()} mt-6`}>Browse products</Link></div>
        ) : (
          <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
            <ul className="divide-y divide-border rounded-xl border border-border">
              {items.map((i) => (
                <li key={cartIdentity(i)} className="flex gap-4 p-4">
                  <img src={productImage(i.image)} alt={i.name} width={96} height={96} className="size-20 rounded-lg bg-surface object-contain object-center p-1.5 sm:size-24" />
                  <div className="flex flex-1 flex-col">
                    <div className="flex justify-between gap-3"><h3 className="font-bold">{i.name}</h3><span className="font-bold text-primary">{money(i.price * i.quantity)}</span></div>
                    {selectionLabel(i) && <p className="text-sm text-muted-foreground">{selectionLabel(i)}</p>}
                    {unitCommercialAdjustment(i.price, i.base_price) > 0 && i.base_price !== undefined ? (
                      <p className="text-sm text-muted-foreground">Base unit: {money(i.base_price)} · Full unit: {money(i.price)}</p>
                    ) : (
                      <p className="text-sm text-muted-foreground">{money(i.price)} each</p>
                    )}
                    <div className="mt-auto flex items-center justify-between pt-3">
                      <div className="flex items-center rounded-md border border-border">
                        <button type="button" className="grid size-9 place-items-center hover:text-primary" onClick={() => setQty(cartIdentity(i), i.quantity - 1)} aria-label="Decrease"><Minus className="size-4" /></button>
                        <span className="w-8 text-center text-sm font-bold">{i.quantity}</span>
                        <button type="button" className="grid size-9 place-items-center hover:text-primary" onClick={() => setQty(cartIdentity(i), i.quantity + 1)} aria-label="Increase"><Plus className="size-4" /></button>
                      </div>
                      <button type="button" onClick={() => remove(cartIdentity(i))} className="flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-destructive"><Trash2 className="size-4" /> Delete</button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <aside className="card-soft h-fit p-6">
              <h2 className="font-display text-xl font-bold text-primary">Summary</h2>
              <div className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between gap-3"><span className="text-muted-foreground">Merchandise base subtotal</span><span className="font-semibold">{money(summary.baseSubtotal)}</span></div>
                {summary.hasAdjustment && (
                  <div className="flex justify-between gap-3"><span className="text-muted-foreground">Included commercial price adjustment</span><span className="font-semibold">{money(summary.adjustment)}</span></div>
                )}
              </div>
              <div className="mt-3 flex justify-between border-t border-border pt-3"><span className="font-bold">Grand total</span><span className="text-xl font-bold text-primary">{money(summary.grandTotal)}</span></div>
              {summary.hasAdjustment && (
                <p className="mt-2 text-xs text-muted-foreground">Commercial price adjustment is already included in the merchandise price — same grand total for Card, PayPal, and Zelle (not a tax or payment-method surcharge).</p>
              )}
              <Link to="/checkout" className={`${buttonVariants({ variant: "accent" })} mt-6 w-full`}>Proceed to checkout</Link>
              <Link to="/productos" className={`${buttonVariants({ variant: "outline" })} mt-2 w-full`}>Continue shopping</Link>
            </aside>
          </div>
        )}
      </div></section>
    </>
  );
}
