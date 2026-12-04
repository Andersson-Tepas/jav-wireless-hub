import { CommonPricingPreview } from "./common-pricing-preview";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { grossUpTarget } from "@/lib/payment-fees";
import { money } from "@/lib/cart";
import { selectionLabel } from "@/lib/variants";
import { saveDeliveryQuoteDetails, finalizeInternationalQuote, saveInternationalQuoteReview } from "@/lib/international-quote.functions";
import type { QuoteReviewInput } from "@/lib/international-quote.schemas";
import { Field, fmt, useInvalidate } from "./shared";
import { PaymentFeeEstimator, useInternationalQuoteSettings } from "./payment-fee-estimator";

type QuoteItem = Tables<"international_shipping_quote_items">;
type Quote = Tables<"international_shipping_quotes"> & { international_shipping_quote_items: QuoteItem[] };
type Settings = Tables<"international_quote_settings">;
type Preview = {
  available: boolean;
  merchandise_subtotal: number;
  margin_percent: number;
  fulfillment_margin: number;
  merchandise_service_total: number;
  items: { item_id: string; name: string; quantity: number; unit_price: number; current_stock: number; available: boolean }[];
};

const countryName = (code: string) => {
  try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { return code; }
};
const nullableMoney = (value: string) => value.trim() === "" ? null : Number(value);
const percentText = (value: number) => (value * 100).toFixed(5).replace(/\.?0+$/, "");
const localExpiry = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);

function QuoteSettings({ settings }: { settings: Settings }) {
  const invalidate = useInvalidate();
  const [countries, setCountries] = useState(settings.allowed_countries.join(", "));
  const [values, setValues] = useState<Record<string, string>>({
    stripe_fx_rate: percentText(settings.stripe_fx_rate),
    margin_percent: String(settings.margin_percent),
    stripe_domestic_rate: percentText(settings.stripe_domestic_rate),
    stripe_domestic_fixed: String(settings.stripe_domestic_fixed),
    stripe_international_rate: percentText(settings.stripe_international_rate),
    stripe_international_fixed: String(settings.stripe_international_fixed),
    paypal_domestic_rate: percentText(settings.paypal_domestic_rate),
    paypal_domestic_fixed: String(settings.paypal_domestic_fixed),
    paypal_international_rate: percentText(settings.paypal_international_rate),
    paypal_international_fixed: String(settings.paypal_international_fixed),
    conservative_rate: percentText(settings.conservative_rate),
    conservative_fixed: String(settings.conservative_fixed),
  });
  const [saving, setSaving] = useState(false);
  const set = (key: string) => (event: React.ChangeEvent<HTMLInputElement>) => setValues((old) => ({ ...old, [key]: event.target.value }));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const allowed = [...new Set(countries.split(/[\s,]+/).map((code) => code.trim().toUpperCase()).filter(Boolean))];
    if (allowed.some((code) => !/^[A-Z]{2}$/.test(code))) { toast.error("Use two-letter ISO country codes, such as US, CA, or MX"); return; }
    setSaving(true);
    const { error } = await supabase.from("international_quote_settings").update({
      allowed_countries: allowed,
      stripe_fx_rate: Number(values["stripe_fx_rate"]) / 100,
      margin_percent: Number(values["margin_percent"]),
      stripe_domestic_rate: Number(values["stripe_domestic_rate"]) / 100,
      stripe_domestic_fixed: Number(values["stripe_domestic_fixed"]),
      stripe_international_rate: Number(values["stripe_international_rate"]) / 100,
      stripe_international_fixed: Number(values["stripe_international_fixed"]),
      paypal_domestic_rate: Number(values["paypal_domestic_rate"]) / 100,
      paypal_domestic_fixed: Number(values["paypal_domestic_fixed"]),
      paypal_international_rate: Number(values["paypal_international_rate"]) / 100,
      paypal_international_fixed: Number(values["paypal_international_fixed"]),
      conservative_rate: Number(values["conservative_rate"]) / 100,
      conservative_fixed: Number(values["conservative_fixed"]),
    }).eq("id", true);
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success("International quote settings saved");
    invalidate("admin-international-quote-settings");
  }

  const rateFields = [
    ["stripe_fx_rate", "Stripe FX add-on % (only if required)"], ["stripe_domestic_rate", "Stripe domestic %"], ["stripe_domestic_fixed", "Stripe domestic fixed"],
    ["stripe_international_rate", "Stripe international %"], ["stripe_international_fixed", "Stripe international fixed"],
    ["paypal_domestic_rate", "PayPal domestic %"], ["paypal_domestic_fixed", "PayPal domestic fixed"],
    ["paypal_international_rate", "PayPal international %"], ["paypal_international_fixed", "PayPal international fixed"],
    ["conservative_rate", "Conservative buffer %"], ["conservative_fixed", "Conservative fixed"],
  ] as const;

  return <form onSubmit={save} className="card-soft space-y-4 p-4">
    <div><h2 className="font-display text-xl font-bold text-primary">Destinations & internal pricing configuration</h2><p className="mt-1 text-sm text-muted-foreground">No countries are enabled by default. Add only destinations the store has reviewed for quote requests; this does not claim automatic fulfillment.</p></div>
    <Field label="Allowed destination ISO codes (comma separated)"><input className="field" value={countries} onChange={(event) => setCountries(event.target.value)} placeholder="CA, MX, DO" /></Field>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="International merchandise markup %"><input required type="number" min="0" max="100" step="0.01" className="field" value={values["margin_percent"]} onChange={set("margin_percent")} /></Field>
      {rateFields.map(([key, label]) => <Field key={key} label={label}><input required type="number" min="0" step={key.endsWith("rate") ? "0.001" : "0.01"} className="field" value={values[key]} onChange={set(key)} /></Field>)}
    </div>
    <p className="text-xs text-muted-foreground">Fee rates are private estimates, not customer surcharges. Markup applies only to new draft requests and can be reviewed per quote. Existing orders and catalog prices never change.</p>
    <p className="text-xs text-muted-foreground">Verified Dec 4, 2026: <a href="https://stripe.com/pricing" target="_blank" rel="noreferrer" className="underline">Stripe US</a> 2.9% + $0.30; international card +1.5 percentage points; FX +1 point only when required. <a href="https://www.paypal.com/us/business/paypal-business-fees" target="_blank" rel="noreferrer" className="underline">PayPal Checkout</a> 3.49% + $0.49 USD; international +1.5 points, subject to account agreement. Fixed fees vary by currency. No customer method surcharge.</p>
    <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save quote settings"}</Button>
  </form>;
}

export function InternationalQuotes() {
  const { data: settings, isLoading: settingsLoading } = useInternationalQuoteSettings();
  const { data = [], isLoading } = useQuery({ queryKey: ["admin-international-quotes"], queryFn: async () => {
    const { data, error } = await supabase.from("international_shipping_quotes").select("*, international_shipping_quote_items(*)").order("created_at", { ascending: false }).limit(200);
    if (error) throw error;
    return data as Quote[];
  } });
  const [filter, setFilter] = useState("review");
  const [selected, setSelected] = useState<Quote | null>(null);
  const list = data.filter((quote) => !filter || quote.status === filter);

  return <div className="space-y-6">
    <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 text-sm"><strong>Quote-only workflow:</strong> delivery requests do not create orders, reserve stock, or collect payment. Online payment and customer acceptance links remain unavailable until a separate verified integration.</div>
    {settings && <><QuoteSettings key={settings.updated_at} settings={settings} /><CommonPricingPreview key={`pricing-${settings.updated_at}`} settings={settings} /></>}
    {settingsLoading && <p className="text-muted-foreground">Loading settings…</p>}
    <div className="flex flex-wrap gap-2">{([["review", "Needs review"], ["quoted", "Finalized"], ["expired", "Expired"], ["cancelled", "Cancelled"], ["", "All"]] as const).map(([key, label]) => <button key={key} type="button" className="chip" data-active={filter === key} onClick={() => setFilter(key)}>{label}</button>)}</div>
    {isLoading && <p className="text-muted-foreground">Loading quote requests…</p>}
    {!isLoading && !list.length && <p className="card-soft p-6 text-muted-foreground">No delivery quote requests in this view.</p>}
    <div className="space-y-3">{list.map((quote) => <article key={quote.id} className="card-soft grid gap-4 p-4 lg:grid-cols-[1.4fr_1fr_auto]">
      <div><p className="font-display text-lg font-bold text-primary">{quote.reference} · {quote.quote_scope === "domestic" ? "U.S. delivery" : "International"}</p><p className="text-sm font-semibold">{quote.customer_name} · {quote.email}</p><p className="mt-1 text-xs text-muted-foreground">{quote.international_shipping_quote_items.map((item) => `${item.quantity}× ${item.name}${selectionLabel(item) ? ` — ${selectionLabel(item)}` : ""}`).join("; ")}</p></div>
      <div className="text-sm"><p className="font-semibold">{countryName(quote.destination_country)} ({quote.destination_country})</p><p className="text-muted-foreground">{quote.city}, {quote.region} {quote.postal_code}</p><p className="mt-1">Current request subtotal: <strong>{money(Number(quote.merchandise_subtotal))}</strong></p>{quote.final_total !== null && <p>Final quote: <strong>{money(Number(quote.final_total))}</strong></p>}<p className="text-xs text-muted-foreground">{fmt(quote.created_at)}</p></div>
      <Button variant="outline" className="h-fit" onClick={() => setSelected(quote)}>{quote.status === "review" ? "Review quote" : "View quote"}</Button>
    </article>)}</div>
    {selected && settings && <QuoteEditor quote={selected} settings={settings} onClose={() => setSelected(null)} />}
  </div>;
}

function QuoteEditor({ quote, settings, onClose }: { quote: Quote; settings: Settings; onClose: () => void }) {
  const invalidate = useInvalidate();
  const queryClient = useQueryClient();
  const saveReview = useServerFn(saveInternationalQuoteReview);
  const finalizeReview = useServerFn(finalizeInternationalQuote);
  const [busy, setBusy] = useState(false);
  const [margin, setMargin] = useState(String(quote.margin_percent));
  const [appliedMargin, setAppliedMargin] = useState(Number(quote.margin_percent));
  const [transport, setTransport] = useState(quote.transport_cost?.toString() ?? "");
  const [duties, setDuties] = useState(quote.duties_taxes?.toString() ?? (quote.quote_scope === "domestic" ? "0" : ""));
  const [brokerage, setBrokerage] = useState(quote.brokerage_insurance?.toString() ?? "");
  const [payer, setPayer] = useState<"DDP" | "DAP" | "">(quote.duties_payer === "DDP" || quote.duties_payer === "DAP" ? quote.duties_payer : quote.quote_scope === "domestic" ? "DDP" : "");
  const [paymentCountry, setPaymentCountry] = useState(quote.payment_country ?? "");
  const saveDetails = useServerFn(saveDeliveryQuoteDetails);
  const [insurance, setInsurance] = useState(quote.insurance_cost?.toString() ?? "");
  const [salesTax, setSalesTax] = useState(quote.sales_tax?.toString() ?? "");
  const [completePrice, setCompletePrice] = useState(quote.complete_price_reviewed);
  const [carrier, setCarrier] = useState(quote.carrier ?? "");
  const [carrierService, setCarrierService] = useState(quote.carrier_service ?? "");
  const [tracking, setTracking] = useState(quote.tracking_number ?? "");
  const [measurements, setMeasurements] = useState<Record<string,string>>(() => { const p = (quote.measured_package ?? {}) as Record<string,unknown>; return Object.fromEntries(["weight","length","width","height","dimensional_weight","billable_weight","weight_unit","dimension_unit"].map(k=>[k,String(p[k] ?? (k === "weight_unit" ? "lb" : k === "dimension_unit" ? "in" : ""))])); });
  const [expiry, setExpiry] = useState(quote.quote_expires_at ? new Date(quote.quote_expires_at).toISOString().slice(0, 16) : localExpiry());
  const [notes, setNotes] = useState(quote.admin_notes ?? "");
  const [checklist, setChecklist] = useState({ sanctions_export: false, carrier_restrictions: false, restricted_goods: false, destination_review: false, ...(quote.review_checklist as Record<string, boolean>) });
  const { data: preview, error: previewError, refetch, isFetching } = useQuery({ queryKey: ["admin-international-quote-preview", quote.id, margin], queryFn: async () => {
    const { data, error } = await supabase.rpc("preview_international_quote", { _quote_id: quote.id });
    if (error) throw error;
    return data as unknown as Preview;
  }, enabled: quote.status === "review" });

  const review = (): QuoteReviewInput => ({
    transport_cost: nullableMoney(transport), duties_taxes: nullableMoney(duties), brokerage_insurance: nullableMoney(brokerage), duties_payer: payer || null,
    payment_country: paymentCountry ? paymentCountry.toUpperCase() : null, quote_expires_at: expiry ? new Date(expiry).toISOString() : null,
    admin_notes: notes, review_checklist: { sanctions_export: checklist.sanctions_export === true, carrier_restrictions: checklist.carrier_restrictions === true, restricted_goods: checklist.restricted_goods === true, destination_review: checklist.destination_review === true },
  });
  const estimatedTotal = useMemo(() => {
    if (!preview) return 0;
    const target = Number(preview.merchandise_service_total) + (nullableMoney(transport) ?? 0) + (nullableMoney(brokerage) ?? 0) + (payer === "DDP" ? (nullableMoney(duties) ?? 0) : 0) + (nullableMoney(insurance) ?? 0) + (nullableMoney(salesTax) ?? 0);
    return quote.quote_scope === "international" ? Math.max(grossUpTarget(target, { percent: settings.stripe_international_rate, fixed: settings.stripe_international_fixed }), grossUpTarget(target, { percent: settings.paypal_international_rate, fixed: settings.paypal_international_fixed })) : target;
  }, [preview, transport, brokerage, payer, duties, insurance, salesTax, settings, quote.quote_scope]);

  async function save(finalize: boolean) {
    if (finalize && !window.confirm("Finalize this immutable quote and email the consolidated price and duty responsibility to the customer? No payment link will be sent.")) return;
    setBusy(true);
    try {
      await saveDetails({ data: { quote_id: quote.id, details: { measured_package: { weight: nullableMoney(measurements["weight"] ?? ""), length: nullableMoney(measurements["length"] ?? ""), width: nullableMoney(measurements["width"] ?? ""), height: nullableMoney(measurements["height"] ?? ""), dimensional_weight: nullableMoney(measurements["dimensional_weight"] ?? ""), billable_weight: nullableMoney(measurements["billable_weight"] ?? ""), weight_unit: measurements["weight_unit"] as "lb" | "kg", dimension_unit: measurements["dimension_unit"] as "in" | "cm" }, carrier, carrier_service: carrierService, tracking_number: tracking, insurance_cost: nullableMoney(insurance), sales_tax: nullableMoney(salesTax), complete_price_reviewed: completePrice } } });
      const marginChanged = Number(margin) !== appliedMargin;
      if (marginChanged) {
        const { error } = await supabase.rpc("update_international_quote_margin", { _quote_id: quote.id, _margin_percent: Number(margin) });
        if (error) throw error;
        setAppliedMargin(Number(margin));
      }
      if (finalize && marginChanged) {
        toast.success("Markup updated. Review the refreshed totals, then finalize again.");
        invalidate("admin-international-quotes", "admin-international-quote-preview");
        await refetch();
        return;
      }
      const result = finalize
        ? await finalizeReview({ data: { quote_id: quote.id, expected_subtotal: Number(preview?.merchandise_subtotal ?? quote.merchandise_subtotal), review: review() } })
        : await saveReview({ data: { quote_id: quote.id, review: review() } });
      if (finalize && !result.customerEmailSent) toast.warning("Quote finalized, but the customer email could not be sent. Follow up manually.");
      else toast.success(finalize ? "Quote finalized and customer email sent" : "Draft review saved");
      invalidate("admin-international-quotes", "admin-international-quote-preview");
      await queryClient.invalidateQueries({ queryKey: ["admin-international-quotes"] });
      if (finalize) onClose();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not save the quote"); }
    finally { setBusy(false); }
  }

  const restrictedCategories = [...new Set(quote.international_shipping_quote_items.map((item) => item.category_id))];
  return <Dialog open onOpenChange={(open) => !open && onClose()}><DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto"><DialogHeader><DialogTitle>{quote.reference} · Delivery quote review</DialogTitle></DialogHeader>
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="space-y-3"><h3 className="font-bold text-primary">Customer & recipient</h3><p className="text-sm">{quote.customer_name} · {quote.email} · {quote.phone}</p><p className="text-sm">{quote.recipient_name} · {quote.recipient_phone}</p><p className="text-sm text-muted-foreground">{quote.street_address}{quote.address_line2 ? `, ${quote.address_line2}` : ""}, {quote.city}, {quote.region} {quote.postal_code}, {countryName(quote.destination_country)}</p>{quote.notes && <p className="text-sm">Customer note: {quote.notes}</p>}
        <h3 className="pt-2 font-bold text-primary">Items & immutable request snapshots</h3><ul className="space-y-2">{quote.international_shipping_quote_items.map((item) => <li key={item.id} className="rounded-lg bg-surface p-3 text-sm"><strong>{item.quantity}× {item.name}</strong>{selectionLabel(item) && <span className="block text-xs">{selectionLabel(item)}</span>}<span className="block text-xs text-muted-foreground">Category: {item.category_id} · Request price: {money(Number(item.unit_price))} · Stock then: {item.stock_at_request}</span></li>)}</ul>
        <p className="text-xs text-muted-foreground">Review sanctions/export controls, carrier rules, destination restrictions, perfumes/alcohol, lithium batteries or used electronics, and jewelry before approval. Categories in this request: {restrictedCategories.join(", ")}.</p>
      </section>
      <section className="space-y-3"><h3 className="font-bold text-primary">Verified quote inputs</h3>
        {quote.status !== "review" ? <div className="rounded-lg bg-surface p-4 text-sm"><p>Status: <strong>{quote.status}</strong></p><p>Merchandise & service: {money(Number(quote.merchandise_service_total))}</p><p>Transport: {money(Number(quote.transport_cost))}</p><p>Duties payer: {quote.duties_payer}</p><p>Final total: <strong>{money(Number(quote.final_total))}</strong></p><p>Expires: {quote.quote_expires_at ? fmt(quote.quote_expires_at) : "—"}</p></div> : <>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="International merchandise markup %"><input disabled={quote.quote_scope === "domestic"} type="number" min="0" max="100" step="0.01" className="field" value={margin} onChange={(event) => setMargin(event.target.value)} /></Field><Field label="Provider-confirmed billing/payment country (optional)"><input className="field uppercase" maxLength={2} value={paymentCountry} onChange={(event) => setPaymentCountry(event.target.value.toUpperCase())} /></Field><Field label="Verified transport USD"><input required type="number" min="0" step="0.01" className="field" value={transport} onChange={(event) => setTransport(event.target.value)} /></Field><Field label="Duties / taxes USD"><input type="number" min="0" step="0.01" className="field" value={duties} onChange={(event) => setDuties(event.target.value)} /></Field><Field label="Brokerage USD (optional; no duplicate insurance)"><input type="number" min="0" step="0.01" className="field" value={brokerage} onChange={(event) => setBrokerage(event.target.value)} /></Field><Field label="Duties payer"><select className="field" value={payer} onChange={(event) => setPayer(event.target.value as "DDP" | "DAP" | "")}><option value="">Select…</option>{quote.quote_scope === "international" && <option value="DAP">DAP — recipient pays customs</option>}<option value="DDP">DDP — store quote includes duties</option></select></Field><Field label="Quote expiry (UTC)"><input required type="datetime-local" className="field" value={expiry} onChange={(event) => setExpiry(event.target.value)} /></Field></div>
          {payer === "DAP" && <p className="rounded-md border border-accent/30 bg-accent/5 p-3 text-xs">Recipient-paid customs costs are not included and are not zero. Any duties amount shown is an estimate only.</p>}
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Insurance USD (verified; 0 if none)"><input type="number" min="0" step="0.01" className="field" value={insurance} onChange={e=>setInsurance(e.target.value)} /></Field><Field label="Applicable sales tax USD (verified; 0 if exempt)"><input type="number" min="0" step="0.01" className="field" value={salesTax} onChange={e=>setSalesTax(e.target.value)} /></Field><Field label="Carrier"><input className="field" value={carrier} onChange={e=>setCarrier(e.target.value)} /></Field><Field label="Carrier / service"><input className="field" value={carrierService} onChange={e=>setCarrierService(e.target.value)} /></Field><Field label="Tracking (if assigned)"><input className="field" value={tracking} onChange={e=>setTracking(e.target.value)} /></Field></div>
          {quote.customer_package && <p className="text-xs text-muted-foreground">Customer package estimate (not verified): {JSON.stringify(quote.customer_package)}</p>}
          <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="text-sm font-bold">Staff-measured package · carrier-verified billable weight</legend>{["weight","length","width","height","dimensional_weight","billable_weight"].map(key=><Field key={key} label={key.replaceAll("_"," ")}><input type="number" min="0.001" step="any" className="field" value={measurements[key]} onChange={e=>setMeasurements(old=>({...old,[key]:e.target.value}))} /></Field>)}{([ ["weight_unit",["lb","kg"]], ["dimension_unit",["in","cm"]] ] as const).map(([key, options])=><Field key={key} label={key.replaceAll("_"," ")}><select className="field" value={measurements[key]} onChange={e=>setMeasurements(old=>({...old,[key]:e.target.value}))}>{options.map(v=><option key={v} value={v}>{v}</option>)}</select></Field>)}</fieldset>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={completePrice} onChange={e=>setCompletePrice(e.target.checked)} />Complete mandatory price/tax and eligibility review: consolidated total and DDP/DAP responsibility may be sent to customer. No payment until full required charges are known and approved; EU/other complete-price jurisdictions remain quote-first.</label>
          <div className="space-y-2 text-sm">{([["sanctions_export", "Sanctions and export controls reviewed"], ["carrier_restrictions", "Carrier quote and restrictions verified"], ["restricted_goods", "Product-specific restrictions reviewed"], ["destination_review", "Destination and recipient eligibility reviewed"]] as const).map(([key, label]) => <label key={key} className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-primary" checked={checklist[key] === true} onChange={(event) => setChecklist((old) => ({ ...old, [key]: event.target.checked }))} />{label}</label>)}</div>
          <Field label="Private admin notes"><textarea className="field h-20 py-2" value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
          <Button type="button" variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()}><RefreshCw /> Refresh current prices & stock</Button>
          {previewError && <p className="text-sm text-destructive">{previewError.message}</p>}
          {preview && <div className="rounded-lg border border-border p-3 text-sm"><p>Current merchandise subtotal: <strong>{money(Number(preview.merchandise_subtotal))}</strong></p><p>Merchandise & fulfillment service ({preview.margin_percent}% markup): <strong>{money(Number(preview.merchandise_service_total))}</strong></p><p className="text-xs text-muted-foreground">Private markup estimate: {money(Number(preview.fulfillment_margin))}; acquisition cost is unknown and retained revenue is not guaranteed profit. International final pricing covers the maximum standard foreign-instrument estimate once; this is a conservative assumption, not a country inferred from the destination or email. FX is not added to USD pricing without verified conversion.</p><p className="mt-2">Estimated final quote: <strong>{money(estimatedTotal)} USD</strong></p>{!preview.available && <p className="mt-2 font-semibold text-destructive">A product or variant is unavailable or lacks current stock. Do not finalize.</p>}</div>}
        </>}
      </section>
    </div>
    {preview && quote.status === "review" && <PaymentFeeEstimator settings={settings} total={estimatedTotal} paymentCountry={paymentCountry} />}
    <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4"><Button variant="outline" onClick={onClose}>Close</Button>{quote.status === "review" && <><Button variant="outline" disabled={busy} onClick={() => void save(false)}>Save draft review</Button><Button variant="accent" disabled={busy || !preview?.available || !completePrice || insurance === "" || salesTax === ""} onClick={() => void save(true)}><CheckCircle2 /> Finalize quote (no payment)</Button></>}</div>
  </DialogContent></Dialog>;
}
