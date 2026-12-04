import * as Dialog from "@radix-ui/react-dialog";

import { useQuery } from "@tanstack/react-query";

import { ArrowLeft, Check, Info, Search, ShoppingCart, X } from "lucide-react";

import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { categoriesQuery, productsQuery, specsOf, type Product } from "@/lib/catalog";

import { money, useCart } from "@/lib/cart";

import { VariantOptions, ColorSwatch } from "@/components/variant-options";
import { unitCommercialAdjustment } from "@/lib/commercial-pricing";
import { publicVariantPricingQuery, variantsQuery, type VariantPricingRow } from "@/lib/variant-queries";
import { compatibleVariants, displayVariantOption, effectiveVariantPrice, hasVariants, isUnconfirmedOption, selectionLabel, stockLabel, summarizeProductPricing, type Variant } from "@/lib/variants";
import { productImage, socialLinks } from "@/lib/site-data";

type CatalogVariant = Variant & { base_price_override?: number | null };

function useAddToCart() {
  const { add } = useCart();

  return (p: Product, variant?: CatalogVariant | null) => {
    const basePrice = effectiveVariantPrice(
      p.base_price ?? p.price,
      variant ? { price_override: variant.base_price_override !== undefined ? variant.base_price_override : variant.price_override } : null,
    );
    add({
      id: p.id,
      name: p.name,
      price: effectiveVariantPrice(p.price, variant),
      base_price: basePrice,
      image: variant?.image || p.image,
      stock: variant?.stock ?? p.stock,
      variant_id: variant?.id ?? null,
      color_snapshot: variant?.color_name ?? null,
      storage_snapshot: variant?.storage ?? null,
    });
  };
}


function Availability({ stock }: { stock: number }) {
  if (stock <= 0)
    return (
      <span className="text-xs font-semibold text-destructive">
        Out of stock
      </span>
    );

  if (stock <= 5)
    return (
      <span className="text-xs font-semibold text-accent">
        Only {stock} left
      </span>
    );

  return (
    <span className="text-xs font-semibold text-success">
      In stock
    </span>
  );
}


export function ProductCard({
  product,
  onOpen,
  variants,
}: {
  product: Product;
  onOpen: () => void;
  variants?: readonly VariantPricingRow[] | undefined;
}) {
  const addToCart = useAddToCart();
  const pricing = summarizeProductPricing(product, variants);

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card transition hover:shadow-lift">

      <button
        type="button"
        onClick={onOpen}
        className="relative aspect-square overflow-hidden bg-surface"
        aria-label={`View details for ${product.name}`}
      >
        <img
          src={productImage(product.image)}
          alt={product.name}
          loading="lazy"
          width={1024}
          height={1024}
          className="h-full w-full object-contain object-center p-3"
        />

        <div className="absolute left-3 top-3 flex flex-col gap-1">
          {product.is_offer && (
            <span className="rounded bg-accent px-2 py-1 text-[11px] font-bold uppercase text-accent-foreground">
              Sale
            </span>
          )}

          {product.is_new && (
            <span className="rounded bg-primary px-2 py-1 text-[11px] font-bold uppercase text-primary-foreground">
              New
            </span>
          )}
        </div>
      </button>

      <div className="flex flex-1 flex-col p-4">

        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {product.brand}
        </p>

        <h3 className="mt-1 line-clamp-1 font-bold text-foreground">
          {product.name}
        </h3>

        <div className="mt-2 flex items-baseline gap-2">

          <span className="text-xl font-extrabold text-primary">
            {pricing.hasRange ? `From ${money(pricing.minPrice)}` : money(pricing.displayPrice)}
          </span>

          {pricing.showOldPrice && product.old_price && (
            <span className="text-sm text-muted-foreground line-through">
              {money(Number(product.old_price))}
            </span>
          )}

        </div>
        {pricing.hasCommercialAdjustment && (
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {pricing.hasRange ? `Merchandise base from ${money(pricing.baseMinPrice)}` : `Merchandise base: ${money(pricing.baseDisplayPrice)}`} · Adjustment included
          </p>
        )}
        <div className="mt-1">
          <Availability stock={product.stock} />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">

          <Button
            variant="outline"
            size="sm"
            onClick={onOpen}
            className="min-w-0 h-auto min-h-9 px-2 text-center text-xs leading-tight whitespace-normal sm:px-3 sm:text-sm sm:whitespace-nowrap"
          >
            View details
          </Button>

          <Button
            size="sm"
            disabled={product.stock <= 0}
            onClick={() => hasVariants(product) ? onOpen() : addToCart(product)}
          >
            <ShoppingCart />
            Add
          </Button>

        </div>

      </div>

    </article>
  );
}


export function ProductDialog({
  product,
  onClose,
}: {
  product: Product | null;
  onClose: () => void;
}) {
  const addToCart = useAddToCart();
  const enabled = !!product && hasVariants(product);
  const { data: variants = [], isPending, isError } = useQuery({ ...variantsQuery(product?.id ?? ""), enabled });
  const [color, setColor] = useState<string | null>(null);
  const [storage, setStorage] = useState<string | null>(null);
  const [view, setView] = useState<"purchase" | "details">("purchase");
  const detailsTriggerRef = useRef<HTMLButtonElement>(null);
  const backButtonRef = useRef<HTMLButtonElement>(null);
  const viewInitialized = useRef(false);

  useEffect(() => {
    if (!viewInitialized.current) {
      viewInitialized.current = true;
      return;
    }
    if (view === "details") backButtonRef.current?.focus();
    else detailsTriggerRef.current?.focus();
  }, [view]);

  const matches = compatibleVariants(variants, color, storage);
  const selected: CatalogVariant | null = enabled && (!product?.color_variants_enabled || !!color) && (!product?.storage_variants_enabled || !!storage) && matches.length === 1 ? (matches[0] ?? null) : null;
  const canAdd = !!product && (enabled ? !!selected && selected.stock > 0 && !isError : product.stock > 0);
  const chosenLabel = selectionLabel({ color_snapshot: selected?.color_name ?? color, storage_snapshot: selected?.storage ?? storage });
  const summary = product ? summarizeProductPricing(product, variants) : null;
  const selectedPrice = product && selected ? effectiveVariantPrice(product.price, selected) : null;
  const selectedBasePrice = product && selected
    ? effectiveVariantPrice(product.base_price ?? product.price, { price_override: selected.base_price_override !== undefined ? selected.base_price_override : selected.price_override })
    : null;
  const exactDisplayBase = selectedBasePrice !== null ? selectedBasePrice : (!enabled && product ? (product.base_price ?? Number(product.price)) : (!summary?.hasRange ? (summary?.baseDisplayPrice ?? null) : null));
  const exactDisplayPrice = selectedPrice !== null ? selectedPrice : (!enabled && product ? Number(product.price) : (!summary?.hasRange ? (summary?.displayPrice ?? null) : null));
  const exactAdjustment = exactDisplayPrice !== null && exactDisplayBase !== null ? unitCommercialAdjustment(exactDisplayPrice, exactDisplayBase) : 0;
  const unconfirmedSelection = !!selected && (isUnconfirmedOption(selected.color_name) || isUnconfirmedOption(selected.storage));
  const needsAvailabilityInquiry = !!selected && (selected.stock <= 0 || unconfirmedSelection);
  const displayPriceText = !product || !summary
    ? ""
    : selectedPrice !== null
      ? money(selectedPrice)
      : summary.hasRange
        ? `From ${money(summary.minPrice)}`
        : money(summary.displayPrice);
  const inquiryMessage = product
    ? `Hello JAV Wireless, I’m interested in ${product.name}${chosenLabel ? ` — ${chosenLabel}` : ""} (${displayPriceText}).${unconfirmedSelection ? " Please confirm the exact option and availability." : selected?.stock === 0 ? " Please confirm availability." : ""}`
    : "";
  const showDialogOldPrice = !!(
    product?.old_price &&
    (selected
      ? selected.price_override === null && Number(product.old_price) > Number(product.price)
      : summary?.showOldPrice)
  );
  const specs = product ? specsOf(product) : [];
  const fixedColor =
    product &&
    !enabled &&
    !/herramient|tool|perfume|fragran/i.test(product.category_id) &&
    product.colors.length === 1 &&
    /^(black|white|blue|red|pink|green|gray|grey|silver|gold|orange|purple|tan|yellow gold|rose gold|graphite)$/i.test(product.colors[0] ?? "")
      ? product.colors[0]
      : null;
  const fixedCapacity = product && !enabled ? displayVariantOption(product.capacity) : "";


  return (
    <Dialog.Root
      open={!!product}
      onOpenChange={(o) => !o && onClose()}
    >
      <Dialog.Portal>

        <Dialog.Overlay
          onClick={onClose}
          className="fixed inset-0 z-50 bg-overlay data-[state=open]:animate-in data-[state=open]:fade-in"
        />

        {product && (
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed left-1/2 top-1/2 z-50 flex max-h-[92dvh] w-[calc(100%-1rem)] max-w-4xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl bg-background shadow-lift md:grid md:min-h-[440px] md:max-h-[min(88vh,600px)] md:w-[calc(100%-2rem)] md:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]"
          >

            <Dialog.Close
              className="absolute right-3 top-3 z-20 grid size-9 place-items-center rounded-full border border-border bg-background/95 text-foreground shadow-soft hover:text-accent"
              aria-label="Close"
            >
              <X className="size-4" />
            </Dialog.Close>

            <div className={`min-w-0 items-center justify-center bg-surface p-3 sm:p-4 md:flex md:h-auto md:max-h-[min(88vh,600px)] md:min-h-0 md:p-6 ${view === "details" ? "hidden md:flex" : "flex h-40 max-h-[28dvh] shrink-0 sm:h-48"}`}>
              <img
                src={productImage(selected?.image || product.image)}
                alt={product.name}
                width={1024}
                height={1024}
                className="h-full max-h-[380px] w-full object-contain object-center"
              />
            </div>

            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:max-h-[min(88vh,600px)]">
              {view === "purchase" ? (
                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5 sm:px-5 sm:py-4 md:px-6 md:py-5">
                  <p className="pr-10 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {product.brand}{product.model ? ` · ${product.model}` : ""}
                  </p>

                  <Dialog.Title className="mt-1 pr-9 font-display text-xl font-bold leading-snug text-foreground sm:text-2xl">
                    {product.name}
                  </Dialog.Title>

                  <div className="mt-2 flex flex-wrap items-baseline gap-2.5">
                    <span className="text-2xl font-extrabold text-primary sm:text-[26px]">
                      {displayPriceText}
                    </span>

                    {showDialogOldPrice && product.old_price && (
                      <span className="text-sm text-muted-foreground line-through">
                        {money(Number(product.old_price))}
                      </span>
                    )}
                  </div>
                  {exactAdjustment > 0 && exactDisplayBase !== null ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Merchandise base: {money(exactDisplayBase)} · Included commercial adjustment: {money(exactAdjustment)}
                    </p>
                  ) : summary?.hasRange && summary.hasCommercialAdjustment ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Merchandise base from {money(summary.baseMinPrice)} · Full common selling price shown
                    </p>
                  ) : null}
                  <div className="mt-1">
                    {enabled ? (
                      <p className="text-xs font-semibold sm:text-sm" aria-live="polite">
                        {isError
                          ? "Could not load options. Please try again."
                          : isPending
                            ? "Loading options..."
                            : selected
                              ? unconfirmedSelection && selected.stock > 0
                                ? "Confirm the exact option and availability with the store"
                                : stockLabel(selected.stock)
                              : product.stock <= 0
                                ? "Out of stock"
                                : "Select a color / storage combination"}
                      </p>
                    ) : (
                      <Availability stock={product.stock} />
                    )}

                    {enabled && (
                      <VariantOptions
                        variants={variants}
                        colorEnabled={product.color_variants_enabled}
                        storageEnabled={product.storage_variants_enabled}
                        color={color}
                        storage={storage}
                        onColor={setColor}
                        onStorage={setStorage}
                      />
                    )}

                    {!enabled && (fixedColor || fixedCapacity) && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs sm:text-sm">
                        {fixedColor && (
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <ColorSwatch name={fixedColor} className="size-4" />
                            {fixedColor}
                          </span>
                        )}
                        {fixedCapacity && (
                          <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-semibold text-foreground">
                            {fixedCapacity}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {product.description && (
                    <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                      {product.description}
                    </p>
                  )}

                  <div className="mt-3">
                    <Button
                      ref={detailsTriggerRef}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setView("details")}
                      className="h-8 gap-1.5 text-xs font-semibold"
                    >
                      <Info className="size-3.5" />
                      {specs.length > 0 ? "Product details & specifications" : "Product details"}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3 pr-14 sm:px-5 md:px-6">
                    <Button
                      ref={backButtonRef}
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setView("purchase")}
                      className="h-8 shrink-0 gap-1 px-2 text-xs font-semibold"
                    >
                      <ArrowLeft className="size-4" />
                      Back
                    </Button>
                    <Dialog.Title className="min-w-0 truncate font-display text-base font-bold text-foreground">
                      {product.name}
                    </Dialog.Title>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5 sm:px-5 sm:py-4 md:px-6">
                    {product.description && (
                      <p className="text-sm leading-6 text-muted-foreground">
                        {product.description}
                      </p>
                    )}

                    <dl className="mt-4 grid grid-cols-2 gap-2.5 text-xs sm:text-sm">
                      <div className="rounded-lg bg-surface p-2.5">
                        <dt className="text-muted-foreground">Colors</dt>
                        <dd className="mt-0.5 font-semibold">
                          {enabled && product.color_variants_enabled ? displayVariantOption(color) || "Select in options" : product.colors.map(displayVariantOption).join(", ") || "—"}
                        </dd>
                      </div>

                      <div className="rounded-lg bg-surface p-2.5">
                        <dt className="text-muted-foreground">Capacity / Size</dt>
                        <dd className="mt-0.5 font-semibold">
                          {enabled && product.storage_variants_enabled ? displayVariantOption(storage) || "Select in options" : displayVariantOption(product.capacity) || "—"}
                        </dd>
                      </div>

                      <div className="rounded-lg bg-surface p-2.5">
                        <dt className="text-muted-foreground">Stock</dt>
                        <dd className="mt-0.5 font-semibold">
                          {selected ? selected.stock : product.stock} units
                        </dd>
                      </div>

                      <div className="rounded-lg bg-surface p-2.5">
                        <dt className="text-muted-foreground">Model</dt>
                        <dd className="mt-0.5 font-semibold">
                          {product.model || "—"}
                        </dd>
                      </div>
                    </dl>

                    {product.features.length > 0 && (
                      <>
                        <h4 className="mt-5 text-sm font-bold">Features</h4>
                        <ul className="mt-2 space-y-1.5">
                          {product.features.map((f) => (
                            <li key={f} className="flex items-start gap-2 text-sm text-muted-foreground">
                              <Check className="mt-0.5 size-4 shrink-0 text-success" />
                              <span>{f}</span>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}

                    {specs.length > 0 && (
                      <>
                        <h4 className="mt-5 text-sm font-bold">Specifications</h4>
                        <dl className="mt-2 divide-y divide-border text-sm">
                          {specs.map((s) => (
                            <div key={s.label} className="flex justify-between gap-4 py-2">
                              <dt className="text-muted-foreground">{s.label}</dt>
                              <dd className="text-right font-semibold">{s.value}</dd>
                            </div>
                          ))}
                        </dl>
                      </>
                    )}

                    {product.financing && (
                      <p className="mt-4 rounded-lg border border-border bg-surface p-3 text-sm">
                        <strong className="text-primary">Financing:</strong> {product.financing}
                      </p>
                    )}
                  </div>
                </>
              )}

              <div className="shrink-0 border-t border-border bg-background px-4 py-3 sm:px-5 md:px-6 md:py-4">
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    disabled={!canAdd}
                    className="h-10 px-3 text-xs sm:h-11 sm:px-4 sm:text-sm"
                    onClick={() => {
                      addToCart(product, selected);
                      onClose();
                    }}
                  >
                    <ShoppingCart className="size-4 shrink-0" />
                    Add to cart
                  </Button>

                  <a
                    className="inline-flex h-10 items-center justify-center rounded-md border border-input px-3 text-center text-xs font-semibold hover:border-primary hover:text-primary sm:h-11 sm:px-4 sm:text-sm"
                    href={`${socialLinks.whatsapp.replace(/\?.*$/, "")}?text=${encodeURIComponent(inquiryMessage)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {needsAvailabilityInquiry ? "Ask about availability" : "Ask about this item"}
                  </a>
                </div>
              </div>
            </div>

          </Dialog.Content>
        )}

      </Dialog.Portal>
    </Dialog.Root>
  );
}


export function ProductGrid({
  products,
  columns = "lg:grid-cols-4",
}: {
  products: Product[];
  columns?: string;
}) {
  const [selected, setSelected] = useState<Product | null>(null);
  const { data: variantPricing = {} } = useQuery(publicVariantPricingQuery);

  if (!products.length)
    return (
      <p className="rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">
        No matching products found.
      </p>
    );

  return (
    <>
      <div
        className={`grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 ${columns}`}
      >
        {products.map((p) => (
          <ProductCard
            key={p.id}
            product={p}
            variants={variantPricing[p.id]}
            onOpen={() => setSelected(p)}
          />
        ))}
      </div>

      <ProductDialog
        key={selected?.id ?? "closed"}
        product={selected}
        onClose={() => setSelected(null)}
      />
    </>
  );
}


export function useProducts() {
  return useQuery(productsQuery);
}


export function ProductBrowser({
  initialCategory = "",
}: {
  initialCategory?: string;
}) {
  const { data: products = [], isLoading } = useProducts();
  const { data: variantPricing = {} } = useQuery(publicVariantPricingQuery);

  const { data: categories = [] } = useQuery(categoriesQuery);

  const [category, setCategory] = useState(initialCategory);

  const [q, setQ] = useState("");

  const [brand, setBrand] = useState("");

  const [maxPrice, setMaxPrice] = useState("");

  const [onlyAvailable, setOnlyAvailable] = useState(false);

  const [sort, setSort] = useState("featured");


  const brands = useMemo(
    () =>
      [
        ...new Set(
          products
            .filter((p) => !category || p.category_id === category)
            .map((p) => p.brand)
        ),
      ].sort(),
    [products, category]
  );


  const list = useMemo(() => {

    const term = q.trim().toLowerCase();
    const effectiveStartPrice = (p: Product) => summarizeProductPricing(p, variantPricing[p.id]).minPrice;

    const r = products.filter(
      (p) =>
        (!category || p.category_id === category) &&
        (!term ||
          `${p.name} ${p.brand} ${p.model}`
            .toLowerCase()
            .includes(term)) &&
        (!brand || p.brand === brand) &&
        (!maxPrice || effectiveStartPrice(p) <= Number(maxPrice)) &&
        (!onlyAvailable || p.stock > 0)
    );

    const s = [...r];

    if (sort === "price-asc")
      s.sort(
        (a, b) =>
          effectiveStartPrice(a) - effectiveStartPrice(b)
      );

    if (sort === "price-desc")
      s.sort(
        (a, b) =>
          effectiveStartPrice(b) - effectiveStartPrice(a)
      );

    if (sort === "new")
      s.sort(
        (a, b) =>
          Number(b.is_new) -
            Number(a.is_new) ||
          b.created_at.localeCompare(a.created_at)
      );

    if (sort === "featured")
      s.sort(
        (a, b) =>
          Number(b.is_featured) -
          Number(a.is_featured)
      );

    return s;

  }, [
    products,
    variantPricing,
    category,
    q,
    brand,
    maxPrice,
    onlyAvailable,
    sort,
  ]);


  return (
    <div>

      <div className="flex gap-2 overflow-x-auto pb-2">

        <button
          type="button"
          className="chip shrink-0"
          data-active={!category}
          onClick={() => {
            setCategory("");
            setBrand("");
          }}
        >
          All
        </button>

        {categories.map((c) => (
          <button
            type="button"
            key={c.id}
            className="chip shrink-0"
            data-active={category === c.id}
            onClick={() => {
              setCategory(c.id);
              setBrand("");
            }}
          >
            {c.name}
          </button>
        ))}

      </div>


      <div className="mt-4 grid gap-3 rounded-xl border border-border bg-surface p-4 md:grid-cols-[2fr_1fr_1fr_1fr_auto]">

        <label className="relative">

          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />

          <input
            className="field pl-9"
            placeholder="Search products..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search"
          />

        </label>


        <select
          className="field"
          value={brand}
          onChange={(e) => setBrand(e.target.value)}
          aria-label="Brand"
        >

          <option value="">
            All brands
          </option>

          {brands.map((b) => (
            <option key={b}>
              {b}
            </option>
          ))}

        </select>


        <select
          className="field"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          aria-label="Price"
        >

          <option value="">
            Any price
          </option>

          <option value="50">
            Up to $50
          </option>

          <option value="200">
            Up to $200
          </option>

          <option value="500">
            Up to $500
          </option>

          <option value="1000">
            Up to $1,000
          </option>

        </select>


        <select
          className="field"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          aria-label="Sort"
        >

          <option value="featured">
            Featured
          </option>

          <option value="new">
            Newest
          </option>

          <option value="price-asc">
            Price: low to high
          </option>

          <option value="price-desc">
            Price: high to low
          </option>

        </select>


        <label className="flex items-center gap-2 text-sm font-semibold">

          <input
            type="checkbox"
            checked={onlyAvailable}
            onChange={(e) =>
              setOnlyAvailable(e.target.checked)
            }
            className="size-4 accent-primary"
          />

          In stock

        </label>

      </div>


      <p className="my-5 text-sm text-muted-foreground">
        {isLoading
          ? "Loading products..."
          : `${list.length} product${
              list.length === 1 ? "" : "s"
            }`}
      </p>


      {!isLoading && (
        <ProductGrid products={list} />
      )}

    </div>
  );
}