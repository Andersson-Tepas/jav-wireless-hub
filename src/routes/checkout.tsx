import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, CheckCircle2, ShoppingCart } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CheckoutDelivery, emptyDestination, type DeliveryMode, type DestinationFields, type PackageEstimate } from "@/components/checkout-delivery";
import { CheckoutSummary } from "@/components/checkout-summary";
import { DeliveryConfirmation } from "@/components/delivery-confirmation";
import { PaymentPicker } from "@/components/payment-picker";
import { buttonVariants } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { money, useCart, type CartItem } from "@/lib/cart";
import { extractCustomerPrefill, mergeCustomerPrefill, type CustomerFormFields } from "@/lib/checkout-prefill";
import { createOrder, getCommonPricingStatus, getPublicDomesticProcessorRates, revalidateCartItems } from "@/lib/commerce.functions";
import { submitInternationalQuote } from "@/lib/international-quote.functions";
import { DEFAULT_DOMESTIC_PROCESSOR_RATES, type DomesticProcessorRates } from "@/lib/payment-fees";
import { deliveryLabels, paymentLabels, statusLabels } from "@/lib/site-data";
import { cartIdentity, selectionLabel } from "@/lib/variants";

export const Route = createFileRoute("/checkout")({
  staticData: { sitemap: false },
  head: () => ({ meta: [{ title: "Checkout — JAV Wireless" }, { name: "description", content: "Enter your information and choose delivery and payment options." }, { property: "og:title", content: "Checkout — JAV Wireless" }, { property: "og:description", content: "Complete your purchase at JAV Wireless." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: CheckoutPage,
});

type Done = { order_number: string; items: CartItem[]; total: number; payment: string; delivery: string; status: string; email: string };

function CheckoutPage() {
  const { items, total, setQty, remove, clear, syncItems } = useCart();
  const submit = useServerFn(createOrder);
  const checkPrices = useServerFn(revalidateCartItems);
  const loadDomesticRates = useServerFn(getPublicDomesticProcessorRates);
  const loadCommonPricingStatus = useServerFn(getCommonPricingStatus);
  const submitQuote = useServerFn(submitInternationalQuote);
  const [form, setForm] = useState<CustomerFormFields>({ customer_name: "", email: "", phone: "", address: "", notes: "" });
  const touchedFields = useRef(new Set<keyof CustomerFormFields>());
  const currencyTouched = useRef(false);
  const [delivery, setDelivery] = useState<DeliveryMode>("pickup");
  const [destination, setDestination] = useState<DestinationFields>(emptyDestination);
  const [quoteDone, setQuoteDone] = useState<{ reference: string; email: string; confirmationSent: boolean } | null>(null);
  const [payment, setPayment] = useState("card");
  const [domesticRates, setDomesticRates] = useState<DomesticProcessorRates>(DEFAULT_DOMESTIC_PROCESSOR_RATES);
  const [commonPricingReady, setCommonPricingReady] = useState<boolean | null>(null);
  const [preferredCurrency, setPreferredCurrency] = useState("USD");
  const [packageDetails, setPackageDetails] = useState<PackageEstimate>({ weight: "", weight_unit: "lb", length: "", width: "", height: "", dimension_unit: "in" });
  const [reference, setReference] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [priceNotice, setPriceNotice] = useState("");
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(async ({ data }) => {
      const user = data.session?.user;
      if (cancelled || !user) return;
      let profile: { full_name?: string | null; email?: string | null; phone?: string | null } | null = null;
      try {
        const res = await supabase.from("customer_profiles").select("full_name,email,phone").eq("user_id", user.id).maybeSingle();
        if (!res.error) profile = res.data;
      } catch { /* fallback to auth metadata */ }
      if (cancelled) return;
      const prefill = extractCustomerPrefill(user, profile);
      setForm((prev) => mergeCustomerPrefill(prev, prefill, touchedFields.current));
      if (!currencyTouched.current) setPreferredCurrency(prefill.preferred_currency);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadDomesticRates()
      .then((rates) => { if (!cancelled) setDomesticRates(rates); })
      .catch(() => { /* keep standard U.S. domestic rates fallback */ });
    void loadCommonPricingStatus()
      .then((status) => { if (!cancelled) setCommonPricingReady(status.active); })
      .catch(() => { if (!cancelled) setCommonPricingReady(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refreshCartPricing(): Promise<{ changed: boolean; unavailable: boolean; freshTotal: number }> {
    const fresh = await checkPrices({
      data: { items: items.map((i) => ({ id: i.id, variant_id: i.variant_id ?? null })) },
    });
    const byKey = new Map(fresh.map((f) => [cartIdentity(f), f]));
    let changed = false;
    let needsSync = false;
    let unavailable = false;
    let freshTotal = 0;
    const nextItems = items.map((item) => {
      const latest = byKey.get(cartIdentity(item));
      if (!latest || !latest.available || latest.price === null || latest.stock < item.quantity) {
        unavailable = true;
        if (latest && latest.price !== null) {
          const nextBase = latest.base_price ?? latest.price;
          const nextQty = latest.stock > 0 ? Math.min(item.quantity, latest.stock) : item.quantity;
          if (latest.price !== item.price || latest.stock !== item.stock || nextQty !== item.quantity) changed = true;
          if (changed || item.base_price !== nextBase) needsSync = true;
          freshTotal += latest.price * nextQty;
          return { ...item, price: latest.price, base_price: nextBase, stock: latest.stock, quantity: nextQty };
        }
        freshTotal += item.price * item.quantity;
        return item;
      }
      const nextBase = latest.base_price ?? latest.price;
      if (latest.price !== item.price || latest.stock !== item.stock) changed = true;
      if (changed || item.base_price !== nextBase) needsSync = true;
      freshTotal += latest.price * item.quantity;
      return { ...item, price: latest.price, base_price: nextBase, stock: latest.stock };
    });
    if (needsSync) {
      syncItems(() => nextItems);
    }
    return { changed, unavailable, freshTotal: Math.round(freshTotal * 100) / 100 };
  }

  const cartRevalidationKey = items.map((i) => `${cartIdentity(i)}:${i.price}:${i.stock}`).join("|");

  useEffect(() => {
    if (!items.length || done) return;
    let cancelled = false;
    void refreshCartPricing()
      .then(({ changed }) => {
        if (!cancelled && changed) {
          setPriceNotice("One or more item prices or stock quantities were updated to reflect current store pricing. Please review your total before confirming.");
        }
      })
      .catch(() => { /* validated again on submit */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartRevalidationKey, done]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault(); setError(""); setPriceNotice(""); setSending(true);
    try {
      if (delivery !== "international" && commonPricingReady !== true) {
        setError("Store pricing is not synchronized yet. No order, quote, or payment was created.");
        return;
      }
      const check = await refreshCartPricing();
      if (check.unavailable) {
        setError("One or more items are no longer available in the requested quantity. Adjust quantities or remove unavailable items in your order summary.");
        return;
      }
      if (check.changed) {
        setPriceNotice("Prices changed for one or more items in your cart. Your total has been updated — please review and click Confirm and pay again.");
        return;
      }
      const expectedTotal = Math.round(total * 100) / 100;
      if (delivery !== "pickup") {
        const quoteItems = items.map((item) => ({ id: item.id, variant_id: item.variant_id ?? null, quantity: item.quantity }));
        const quoteFingerprint = JSON.stringify({ form, destination, packageDetails, delivery, quoteItems });
        let checkoutKey = "";
        try {
          const saved: unknown = JSON.parse(sessionStorage.getItem("jav-international-quote-attempt") ?? "null");
          if (saved && typeof saved === "object" && "fingerprint" in saved && "key" in saved && saved.fingerprint === quoteFingerprint && typeof saved.key === "string" && /^[0-9a-f-]{36}$/i.test(saved.key)) checkoutKey = saved.key;
        } catch { /* Storage is optional. */ }
        if (!checkoutKey) checkoutKey = crypto.randomUUID();
        try { sessionStorage.setItem("jav-international-quote-attempt", JSON.stringify({ fingerprint: quoteFingerprint, key: checkoutKey })); } catch { /* Storage is optional. */ }
        const result = await submitQuote({ data: { checkout_key: checkoutKey, customer_name: form.customer_name, email: form.email, phone: form.phone, notes: form.notes || undefined, ...destination, destination_country: delivery === "shipping" ? "US" : destination.destination_country, quote_scope: delivery === "shipping" ? "domestic" : "international", package_details: { weight: packageDetails.weight ? Number(packageDetails.weight) : null, weight_unit: packageDetails.weight_unit as "lb" | "kg", length: packageDetails.length ? Number(packageDetails.length) : null, width: packageDetails.width ? Number(packageDetails.width) : null, height: packageDetails.height ? Number(packageDetails.height) : null, dimension_unit: packageDetails.dimension_unit as "in" | "cm" }, items: quoteItems } });
        try { sessionStorage.removeItem("jav-international-quote-attempt"); } catch { /* Storage is optional. */ }
        setQuoteDone({ reference: result.reference, email: form.email, confirmationSent: result.confirmationSent });
        clear();
        return;
      }
      const fingerprint = JSON.stringify({ form, delivery, payment, reference, expectedTotal, items: items.map(i => ({ id: i.id, variant_id: i.variant_id, quantity: i.quantity })) });
      try {
        const saved: unknown = JSON.parse(sessionStorage.getItem("jav-checkout-attempt") ?? "null");
        if (saved && typeof saved === "object" && "fingerprint" in saved && "key" in saved && saved.fingerprint === fingerprint && typeof saved.key === "string" && /^[0-9a-f-]{36}$/i.test(saved.key)) attempt.current = { fingerprint, key: saved.key };
      } catch { /* A storage failure does not prevent checkout. */ }
      if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: crypto.randomUUID() };
      try { sessionStorage.setItem("jav-checkout-attempt", JSON.stringify(attempt.current)); } catch { /* optional persistence */ }
      const r = await submit({ data: { ...form, checkout_key: attempt.current.key, expected_total: expectedTotal, address: undefined, notes: form.notes || undefined, delivery_method: delivery, destination_country: undefined, payment_method: payment as "card", payment_reference: reference || undefined, return_origin: window.location.origin, items: items.map((i) => ({ id: i.id, variant_id: i.variant_id ?? null, quantity: i.quantity })) } });
      try { sessionStorage.removeItem("jav-checkout-attempt"); } catch { /* optional persistence */ }
      attempt.current = null;
      if (r.checkout_url) { clear(); window.location.assign(r.checkout_url); return; }
      setDone({ order_number: r.order_number, items: r.items.map(i => ({ id: i.product_id, variant_id: i.variant_id, name: i.name, price: i.price, image: i.image ?? "", stock: i.quantity, quantity: i.quantity, color_snapshot: i.color_snapshot, storage_snapshot: i.storage_snapshot })), total: r.total, payment, delivery, status: r.status, email: r.email });
      clear();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (/Prices have changed/i.test(msg)) {
        void refreshCartPricing().catch(() => { /* ignore */ });
        setPriceNotice(msg);
      } else {
        setError(msg && msg.length < 120 ? msg : "We could not process your order. Please review your information.");
      }
    } finally { setSending(false); }
  }

  if (quoteDone) return <section className="section-pad"><div className="container-page max-w-2xl"><div className="card-soft p-8 text-center"><CheckCircle2 className="mx-auto size-14 text-success" /><h1 className="mt-4 font-display text-3xl font-bold text-primary">Quote request received</h1><p className="mt-2 text-muted-foreground">Reference</p><p className="font-display text-4xl font-bold text-accent">{quoteDone.reference}</p><p className="mt-4 text-sm text-muted-foreground">{quoteDone.confirmationSent ? `We sent a confirmation to ${quoteDone.email}.` : "Your request is saved, but the confirmation email could not be sent."} Our team will manually review the destination, product restrictions, carrier costs, duties, and current availability.</p><div className="mt-5 rounded-lg bg-surface p-4 text-sm"><strong>No payment was collected and no inventory was reserved.</strong><p className="mt-1 text-muted-foreground">Delivery costs depend on destination and package weight/dimensions. No delivery is included or paid. Our team will confirm the complete applicable price and duty responsibility before any payment. Delivery quotes currently require manual coordination, not online payment.</p></div><Link to="/productos" className={`${buttonVariants()} mt-6`}>Continue shopping</Link></div></div></section>;

  if (done) return (
    <section className="section-pad"><div className="container-page max-w-2xl">
      <div className="card-soft p-8 text-center">
        <CheckCircle2 className="mx-auto size-14 text-success" />
        <h1 className="mt-4 font-display text-3xl font-bold text-primary">Order received</h1>
        <p className="mt-2 text-muted-foreground">Order number</p>
        <p className="font-display text-4xl font-bold text-accent">{done.order_number}</p>
      </div>
      <div className="card-soft mt-6 p-6">
        <ul className="divide-y divide-border">{done.items.map((i) => <li key={cartIdentity(i)} className="flex justify-between py-2 text-sm"><span>{i.quantity} × {i.name}{selectionLabel(i) && <span className="block text-xs text-muted-foreground">{selectionLabel(i)}</span>}</span><span className="font-semibold">{money(i.price * i.quantity)}</span></li>)}</ul>
        <dl className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Grand total</dt><dd className="text-lg font-bold text-primary">{money(done.total)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Payment method</dt><dd className="font-semibold">{paymentLabels[done.payment]}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Delivery</dt><dd className="font-semibold">{deliveryLabels[done.delivery]}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Status</dt><dd className="font-semibold text-accent">{statusLabels[done.status]}</dd></div>
        </dl>
        <DeliveryConfirmation name={form.customer_name} order={done.order_number} delivery={done.delivery} verified={false} />
        <Link to="/seguimiento" search={{ orden: done.order_number, contacto: done.email }} className={`${buttonVariants()} mt-6 w-full`}>Track my order</Link>
      </div>
    </div></section>
  );

  if (!items.length) {
    return (
      <section className="py-12 sm:py-16">
        <div className="container-page max-w-md text-center">
          <ShoppingCart className="mx-auto size-12 text-muted-foreground" />
          <h1 className="mt-4 font-display text-2xl font-bold text-primary">Your cart is empty</h1>
          <p className="mt-2 text-sm text-muted-foreground">Add products from our catalog to check out or request a delivery quote.</p>
          <Link to="/productos" className={`${buttonVariants({ variant: "accent" })} mt-6`}>Browse products</Link>
        </div>
      </section>
    );
  }

  const set = (k: keyof CustomerFormFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    touchedFields.current.add(k);
    setForm((prev) => ({ ...prev, [k]: e.target.value }));
  };

  return (
    <>
      <section className="border-b border-border bg-surface">
        <div className="container-page flex flex-wrap items-center justify-between gap-3 py-4 sm:py-5">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold text-primary sm:text-3xl">Checkout</h1>
            <p className="text-xs text-muted-foreground sm:text-sm">Review items, choose delivery, and complete your order.</p>
          </div>
          <Link to="/productos" className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline sm:text-sm">
            <ArrowLeft className="size-4" />
            Continue shopping
          </Link>
        </div>
      </section>
      <section className="py-6 sm:py-8">
        <form onSubmit={onSubmit} className="container-page grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
          <div className="min-w-0 space-y-5">
            <div className="card-soft p-4 sm:p-5">
              <h2 className="font-display text-lg font-bold text-primary">1. Your information</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-xs font-semibold">
                  Full name *
                  <input required minLength={2} maxLength={100} autoComplete="name" className="field" value={form.customer_name} onChange={set("customer_name")} />
                </label>
                <label className="grid gap-1 text-xs font-semibold">
                  Phone *
                  <input required minLength={7} maxLength={30} type="tel" autoComplete="tel" className="field" value={form.phone} onChange={set("phone")} />
                </label>
                <label className="grid gap-1 text-xs font-semibold sm:col-span-2">
                  Email address *
                  <input required type="email" maxLength={255} autoComplete="email" className="field" value={form.email} onChange={set("email")} />
                </label>
              </div>
            </div>

            <CheckoutDelivery
              delivery={delivery}
              onDeliveryChange={setDelivery}
              destination={destination}
              onDestinationChange={setDestination}
              packageDetails={packageDetails}
              onPackageDetailsChange={setPackageDetails}
              preferredCurrency={preferredCurrency}
              onPreferredCurrencyChange={(next) => { currencyTouched.current = true; setPreferredCurrency(next); }}
              notes={form.notes}
              onNotesChange={(next) => { touchedFields.current.add("notes"); setForm((prev) => ({ ...prev, notes: next })); }}
            />

            {delivery === "pickup" && (
              <div className="card-soft p-4 sm:p-5">
                <h2 className="font-display text-lg font-bold text-primary">3. Payment</h2>
                <div className="mt-3">
                  <PaymentPicker value={payment} onChange={setPayment} reference={reference} onReference={setReference} amount={money(total)} />
                </div>
              </div>
            )}
          </div>

          <CheckoutSummary
            items={items}
            delivery={delivery}
            payment={payment}
            domesticRates={domesticRates}
            commonPricingReady={commonPricingReady}
            sending={sending}
            priceNotice={priceNotice}
            error={error}
            onSetQty={setQty}
            onRemove={remove}
          />
        </form>
      </section>
    </>
  );
}
