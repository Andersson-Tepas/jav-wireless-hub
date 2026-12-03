import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Globe2, MapPin, Truck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { PageIntro } from "@/components/site-shell";
import { PaymentPicker } from "@/components/payment-picker";
import { createOrder, revalidateCartItems } from "@/lib/commerce.functions";
import { submitInternationalQuote } from "@/lib/international-quote.functions";
import { cartIdentity, selectionLabel } from "@/lib/variants";
import { money, useCart, type CartItem } from "@/lib/cart";
import { deliveryLabels, paymentLabels, productImage, statusLabels } from "@/lib/site-data";

export const Route = createFileRoute("/checkout")({
  staticData: { sitemap: false },
  head: () => ({ meta: [{ title: "Checkout — JAV Wireless" }, { name: "description", content: "Enter your information and choose delivery and payment options." }, { property: "og:title", content: "Checkout — JAV Wireless" }, { property: "og:description", content: "Complete your purchase at JAV Wireless." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: CheckoutPage,
});

type Done = { order_number: string; items: CartItem[]; total: number; payment: string; delivery: string; status: string; email: string };
type InternationalFields = { recipient_name: string; recipient_phone: string; destination_country: string; region: string; city: string; postal_code: string; street_address: string; address_line2: string };
const emptyInternational: InternationalFields = { recipient_name: "", recipient_phone: "", destination_country: "", region: "", city: "", postal_code: "", street_address: "", address_line2: "" };

function CheckoutPage() {
  const { items, total, clear, syncItems } = useCart();
  const submit = useServerFn(createOrder);
  const checkPrices = useServerFn(revalidateCartItems);
  const submitQuote = useServerFn(submitInternationalQuote);
  const [form, setForm] = useState({ customer_name: "", email: "", phone: "", address: "", notes: "" });
  const [delivery, setDelivery] = useState<"pickup" | "shipping" | "international">("pickup");
  const [international, setInternational] = useState(emptyInternational);
  const [quoteDone, setQuoteDone] = useState<{ reference: string; email: string; confirmationSent: boolean } | null>(null);
  const [payment, setPayment] = useState("card");
  const [reference, setReference] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [priceNotice, setPriceNotice] = useState("");
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  async function refreshCartPricing(): Promise<{ changed: boolean; unavailable: boolean; freshTotal: number }> {
    const fresh = await checkPrices({
      data: { items: items.map((i) => ({ id: i.id, variant_id: i.variant_id ?? null })) },
    });
    const byKey = new Map(fresh.map((f) => [cartIdentity(f), f]));
    let changed = false;
    let unavailable = false;
    let freshTotal = 0;
    const nextItems = items.map((item) => {
      const latest = byKey.get(cartIdentity(item));
      if (!latest || !latest.available || latest.price === null || latest.stock < item.quantity) {
        unavailable = true;
        if (latest && latest.price !== null) {
          if (latest.price !== item.price || latest.stock !== item.stock) changed = true;
          freshTotal += latest.price * item.quantity;
          return { ...item, price: latest.price, stock: latest.stock };
        }
        freshTotal += item.price * item.quantity;
        return item;
      }
      if (latest.price !== item.price || latest.stock !== item.stock) changed = true;
      freshTotal += latest.price * item.quantity;
      return { ...item, price: latest.price, stock: latest.stock };
    });
    if (changed) {
      syncItems(() => nextItems);
    }
    return { changed, unavailable, freshTotal: Math.round(freshTotal * 100) / 100 };
  }

  useEffect(() => {
    if (!items.length || done) return;
    let cancelled = false;
    void refreshCartPricing()
      .then(({ changed }) => {
        if (!cancelled && changed) {
          setPriceNotice("One or more item prices were updated to reflect current store pricing. Please review your total before confirming.");
        }
      })
      .catch(() => { /* validated again on submit */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault(); setError(""); setPriceNotice(""); setSending(true);
    try {
      const check = await refreshCartPricing();
      if (check.unavailable) {
        setError("One or more items in your cart are no longer available in the requested quantity. Please return to your cart to review.");
        return;
      }
      if (check.changed) {
        setPriceNotice("Prices changed for one or more items in your cart. Your total has been updated — please review and click Confirm and pay again.");
        return;
      }
      const expectedTotal = Math.round(total * 100) / 100;
      if (delivery === "international") {
        const quoteItems = items.map((item) => ({ id: item.id, variant_id: item.variant_id ?? null, quantity: item.quantity }));
        const quoteFingerprint = JSON.stringify({ form, international, quoteItems });
        let checkoutKey = "";
        try {
          const saved: unknown = JSON.parse(sessionStorage.getItem("jav-international-quote-attempt") ?? "null");
          if (saved && typeof saved === "object" && "fingerprint" in saved && "key" in saved && saved.fingerprint === quoteFingerprint && typeof saved.key === "string" && /^[0-9a-f-]{36}$/i.test(saved.key)) checkoutKey = saved.key;
        } catch { /* Storage is optional. */ }
        if (!checkoutKey) checkoutKey = crypto.randomUUID();
        try { sessionStorage.setItem("jav-international-quote-attempt", JSON.stringify({ fingerprint: quoteFingerprint, key: checkoutKey })); } catch { /* Storage is optional. */ }
        const result = await submitQuote({ data: { checkout_key: checkoutKey, customer_name: form.customer_name, email: form.email, phone: form.phone, notes: form.notes || undefined, ...international, items: quoteItems } });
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
      const r = await submit({ data: { ...form, checkout_key: attempt.current.key, expected_total: expectedTotal, address: delivery === "shipping" ? form.address : undefined, notes: form.notes || undefined, delivery_method: delivery, destination_country: delivery === "shipping" ? "US" : undefined, payment_method: payment as "card", payment_reference: reference || undefined, return_origin: window.location.origin, items: items.map((i) => ({ id: i.id, variant_id: i.variant_id ?? null, quantity: i.quantity })) } });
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

  if (quoteDone) return <section className="section-pad"><div className="container-page max-w-2xl"><div className="card-soft p-8 text-center"><CheckCircle2 className="mx-auto size-14 text-success" /><h1 className="mt-4 font-display text-3xl font-bold text-primary">Quote request received</h1><p className="mt-2 text-muted-foreground">Reference</p><p className="font-display text-4xl font-bold text-accent">{quoteDone.reference}</p><p className="mt-4 text-sm text-muted-foreground">{quoteDone.confirmationSent ? `We sent a confirmation to ${quoteDone.email}.` : "Your request is saved, but the confirmation email could not be sent."} Our team will manually review the destination, product restrictions, carrier costs, duties, and current availability.</p><div className="mt-5 rounded-lg bg-surface p-4 text-sm"><strong>No payment was collected and no inventory was reserved.</strong><p className="mt-1 text-muted-foreground">Transport and customs costs are not included until a final quote lists them. Online payment is not available for international quotes.</p></div><Link to="/productos" className={`${buttonVariants()} mt-6`}>Continue shopping</Link></div></div></section>;

  if (done) return (
    <section className="section-pad"><div className="container-page max-w-2xl">
      <div className="card-soft p-8 text-center">
        <CheckCircle2 className="mx-auto size-14 text-success" />
        <h1 className="mt-4 font-display text-3xl font-bold text-primary">Thank you for your purchase!</h1>
        <p className="mt-2 text-muted-foreground">Order number</p>
        <p className="font-display text-4xl font-bold text-accent">{done.order_number}</p>
      </div>
      <div className="card-soft mt-6 p-6">
        <ul className="divide-y divide-border">{done.items.map((i) => <li key={cartIdentity(i)} className="flex justify-between py-2 text-sm"><span>{i.quantity} × {i.name}{selectionLabel(i) && <span className="block text-xs text-muted-foreground">{selectionLabel(i)}</span>}</span><span className="font-semibold">{money(i.price * i.quantity)}</span></li>)}</ul>
        <dl className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Total</dt><dd className="text-lg font-bold text-primary">{money(done.total)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Payment method</dt><dd className="font-semibold">{paymentLabels[done.payment]}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Delivery</dt><dd className="font-semibold">{deliveryLabels[done.delivery]}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Status</dt><dd className="font-semibold text-accent">{statusLabels[done.status]}</dd></div>
        </dl>
        <Link to="/seguimiento" search={{ orden: done.order_number, contacto: done.email }} className={`${buttonVariants()} mt-6 w-full`}>Track my order</Link>
      </div>
    </div></section>
  );

  if (!items.length) return <section className="section-pad"><div className="container-page text-center"><p className="text-lg font-semibold">Your cart is empty.</p><Link to="/productos" className={`${buttonVariants()} mt-6`}>View products</Link></div></section>;

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <>
      <PageIntro eyebrow="Checkout" title="Checkout" description="Enter your information, choose delivery, and select a payment method." />
      <section className="section-pad"><form onSubmit={onSubmit} className="container-page grid gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <div className="card-soft p-6">
            <h2 className="font-display text-xl font-bold text-primary">1. Your information</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-semibold">Full name<input required minLength={2} maxLength={100} className="field" value={form.customer_name} onChange={set("customer_name")} /></label>
              <label className="grid gap-1.5 text-sm font-semibold">Phone<input required minLength={7} maxLength={30} type="tel" className="field" value={form.phone} onChange={set("phone")} /></label>
              <label className="grid gap-1.5 text-sm font-semibold sm:col-span-2">Email address<input required type="email" maxLength={255} className="field" value={form.email} onChange={set("email")} /></label>
            </div>
          </div>
          <div className="card-soft p-6">
            <h2 className="font-display text-xl font-bold text-primary">2. Delivery</h2>
            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              {([["pickup", MapPin, "In-store pickup", "Free · we’ll notify you when it’s ready"], ["shipping", Truck, "U.S. shipping", "United States only · includes tracking"], ["international", Globe2, "International shipping", "Request a quote · no payment today"]] as const).map(([id, Icon, label, sub]) => (
                <label key={id} className={`flex cursor-pointer gap-3 rounded-lg border p-4 ${delivery === id ? "border-primary bg-primary/5" : "border-border"}`}>
                  <input type="radio" name="delivery" className="sr-only" checked={delivery === id} onChange={() => setDelivery(id)} />
                  <Icon className="size-5 text-primary" /><span><span className="block font-semibold">{label}</span><span className="text-xs text-muted-foreground">{sub}</span></span>
                </label>
              ))}
            </div>
            {delivery === "shipping" && <><label className="mt-4 grid gap-1.5 text-sm font-semibold">U.S. shipping address<input required minLength={6} maxLength={300} className="field" value={form.address} onChange={set("address")} placeholder="Street, unit number, city, state, ZIP code" /></label><p className="mt-2 text-xs text-muted-foreground">Destination country: <strong>United States (US)</strong>. Use International shipping for every non-U.S. destination.</p></>}
            {delivery === "international" && <InternationalDestinationFields value={international} onChange={setInternational} />}
            <label className="mt-4 grid gap-1.5 text-sm font-semibold">Notes (optional)<textarea maxLength={500} className="field h-20 py-2" value={form.notes} onChange={set("notes")} /></label>
          </div>
          {delivery !== "international" && <div className="card-soft p-6">
            <h2 className="font-display text-xl font-bold text-primary">3. Payment</h2>
            <div className="mt-4"><PaymentPicker value={payment} onChange={setPayment} reference={reference} onReference={setReference} amount={money(total)} /></div>
          </div>}
        </div>
        <aside className="card-soft h-fit p-6 lg:sticky lg:top-28">
          <h2 className="font-display text-xl font-bold text-primary">Your order</h2>
          <ul className="mt-4 space-y-3">{items.map((i) => <li key={cartIdentity(i)} className="flex items-center gap-3 text-sm"><img src={productImage(i.image)} alt="" width={48} height={48} className="size-12 rounded bg-surface object-contain object-center p-1" /><span className="flex-1">{i.quantity} × {i.name}{selectionLabel(i) && <span className="block text-xs text-muted-foreground">{selectionLabel(i)}</span>}</span><span className="font-semibold">{money(i.price * i.quantity)}</span></li>)}</ul>
          <div className="mt-4 flex justify-between border-t border-border pt-4"><span className="font-bold">{delivery === "international" ? "Current merchandise subtotal" : "Total"}</span><span className="text-xl font-bold text-primary">{money(total)}</span></div>
          {delivery === "international" && <p className="mt-3 text-xs text-muted-foreground">This is not a final international quote. Transport, duties, taxes, brokerage, and fulfillment service are reviewed separately.</p>}
          {priceNotice && <p role="status" className="mt-4 rounded-md border border-primary/30 bg-primary/5 p-3 text-sm font-medium text-primary">{priceNotice}</p>}
          {error && <p className="mt-4 text-sm font-semibold text-destructive">{error}</p>}
          <Button type="submit" variant="accent" className="mt-6 w-full" disabled={sending}>{sending ? "Processing..." : delivery === "international" ? "Request international quote" : "Confirm and pay"}</Button>
        </aside>
      </form></section>
    </>
  );
}

function InternationalDestinationFields({ value, onChange }: { value: InternationalFields; onChange: (value: InternationalFields) => void }) {
  const set = (key: keyof InternationalFields) => (event: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [key]: event.target.value });
  return <fieldset className="mt-5 rounded-lg border border-border p-4"><legend className="px-2 text-sm font-bold text-primary">International recipient & destination</legend><div className="grid gap-4 sm:grid-cols-2">
    <label className="grid gap-1.5 text-sm font-semibold">Recipient full name<input required minLength={2} maxLength={100} className="field" value={value.recipient_name} onChange={set("recipient_name")} /></label>
    <label className="grid gap-1.5 text-sm font-semibold">Recipient phone<input required minLength={7} maxLength={30} type="tel" className="field" value={value.recipient_phone} onChange={set("recipient_phone")} /></label>
    <label className="grid gap-1.5 text-sm font-semibold">Country (ISO code)<input required pattern="[A-Za-z]{2}" maxLength={2} className="field uppercase" placeholder="CA" value={value.destination_country} onChange={(event) => onChange({ ...value, destination_country: event.target.value.toUpperCase() })} /></label>
    <label className="grid gap-1.5 text-sm font-semibold">State / province / region<input required minLength={2} maxLength={100} className="field" value={value.region} onChange={set("region")} /></label>
    <label className="grid gap-1.5 text-sm font-semibold">City<input required minLength={2} maxLength={100} className="field" value={value.city} onChange={set("city")} /></label>
    <label className="grid gap-1.5 text-sm font-semibold">Postal code<input required minLength={2} maxLength={20} className="field" value={value.postal_code} onChange={set("postal_code")} /></label>
    <label className="grid gap-1.5 text-sm font-semibold sm:col-span-2">Street address<input required minLength={5} maxLength={300} className="field" value={value.street_address} onChange={set("street_address")} /></label>
    <label className="grid gap-1.5 text-sm font-semibold sm:col-span-2">Apartment, suite, etc. (optional)<input maxLength={200} className="field" value={value.address_line2} onChange={set("address_line2")} /></label>
  </div><p className="mt-3 text-xs text-muted-foreground">Requests are reviewed manually. Submission does not guarantee fulfillment, product eligibility, stock, or a shipping rate.</p></fieldset>;
}
