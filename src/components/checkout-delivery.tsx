import { Globe2, MapPin, Truck } from "lucide-react";
import { countries, currencyNotice, fiatCurrencies } from "@/lib/currency-reference";

export type DeliveryMode = "pickup" | "shipping" | "international";

export type DestinationFields = {
  recipient_name: string;
  recipient_phone: string;
  destination_country: string;
  region: string;
  city: string;
  postal_code: string;
  street_address: string;
  address_line2: string;
};

export type PackageEstimate = {
  weight: string;
  weight_unit: string;
  length: string;
  width: string;
  height: string;
  dimension_unit: string;
};

export const emptyDestination: DestinationFields = {
  recipient_name: "",
  recipient_phone: "",
  destination_country: "",
  region: "",
  city: "",
  postal_code: "",
  street_address: "",
  address_line2: "",
};

type CheckoutDeliveryProps = {
  delivery: DeliveryMode;
  onDeliveryChange: (mode: DeliveryMode) => void;
  destination: DestinationFields;
  onDestinationChange: (next: DestinationFields) => void;
  packageDetails: PackageEstimate;
  onPackageDetailsChange: (next: PackageEstimate) => void;
  preferredCurrency: string;
  onPreferredCurrencyChange: (currency: string) => void;
  notes: string;
  onNotesChange: (notes: string) => void;
};

const STORE_ADDRESS = "61 Pine Aire Dr, Bay Shore, NY 11706";

const DELIVERY_OPTIONS = [
  { id: "pickup", icon: MapPin, label: "In-store pickup", sub: "Pay now · pickup in Bay Shore, NY" },
  { id: "shipping", icon: Truck, label: "U.S. shipping", sub: "Delivery quote · no payment today" },
  { id: "international", icon: Globe2, label: "International", sub: "Delivery quote · no payment today" },
] as const;

export function CheckoutDelivery({
  delivery,
  onDeliveryChange,
  destination,
  onDestinationChange,
  packageDetails,
  onPackageDetailsChange,
  preferredCurrency,
  onPreferredCurrencyChange,
  notes,
  onNotesChange,
}: CheckoutDeliveryProps) {
  const isDomestic = delivery === "shipping";
  const setField = (key: keyof DestinationFields) => (e: React.ChangeEvent<HTMLInputElement>) =>
    onDestinationChange({ ...destination, [key]: e.target.value });

  return (
    <div className="card-soft p-4 sm:p-5">
      <h2 className="font-display text-lg font-bold text-primary">2. Delivery</h2>
      <div className="mt-3 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Delivery method">
        {DELIVERY_OPTIONS.map(({ id, icon: Icon, label, sub }) => (
          <label
            key={id}
            className={`flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border p-3 transition ${
              delivery === id ? "border-primary bg-primary/5" : "border-border hover:border-primary/40"
            }`}
          >
            <input
              type="radio"
              name="delivery"
              className="sr-only"
              checked={delivery === id}
              onChange={() => {
                onDeliveryChange(id);
                if (id === "shipping") onDestinationChange({ ...destination, destination_country: "US" });
                else if (id === "international" && destination.destination_country === "US") {
                  onDestinationChange({ ...destination, destination_country: "" });
                }
              }}
            />
            <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-foreground">{label}</span>
              <span className="block text-xs text-muted-foreground">{sub}</span>
            </span>
          </label>
        ))}
      </div>

      {delivery === "pickup" ? (
        <div className="mt-3 rounded-lg border border-border bg-surface p-3.5 text-xs text-muted-foreground" data-testid="pickup-notice">
          <p className="font-semibold text-primary">Store pickup: {STORE_ADDRESS}</p>
          <p className="mt-1">
            Verified-paid orders receive pickup confirmation. This total covers merchandise and store pickup only — shipping and import duties/taxes are excluded. Optional separate delivery may be quoted later and must be approved before dispatch; contact us for cancellation or refund options if delivery cannot be arranged.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <fieldset className="rounded-lg border border-border p-3.5 sm:p-4">
            <legend className="px-1.5 text-xs font-bold uppercase tracking-wide text-primary">
              {isDomestic ? "U.S. shipping address" : "International destination"}
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold">
                Recipient full name *
                <input required minLength={2} maxLength={100} autoComplete="shipping name" className="field" value={destination.recipient_name} onChange={setField("recipient_name")} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                Recipient phone *
                <input required minLength={7} maxLength={30} type="tel" autoComplete="shipping tel" className="field" value={destination.recipient_phone} onChange={setField("recipient_phone")} />
              </label>
              {!isDomestic && (
                <label className="grid gap-1 text-xs font-semibold sm:col-span-2">
                  Destination country (subject to allowlist & export review) *
                  <select
                    required
                    className="field"
                    value={destination.destination_country}
                    onChange={(e) => onDestinationChange({ ...destination, destination_country: e.target.value })}
                  >
                    <option value="">Select country…</option>
                    {countries.filter((c) => c.code !== "US").map((c) => (
                      <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="grid gap-1 text-xs font-semibold sm:col-span-2">
                Street address *
                <input required minLength={5} maxLength={300} autoComplete="shipping address-line1" className="field" value={destination.street_address} onChange={setField("street_address")} />
              </label>
              <label className="grid gap-1 text-xs font-semibold sm:col-span-2">
                Apartment, suite, unit (optional)
                <input maxLength={200} autoComplete="shipping address-line2" className="field" value={destination.address_line2} onChange={setField("address_line2")} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                City *
                <input required minLength={2} maxLength={100} autoComplete="shipping address-level2" className="field" value={destination.city} onChange={setField("city")} />
              </label>
              <label className="grid gap-1 text-xs font-semibold">
                {isDomestic ? "State *" : "State / province / region *"}
                <input required minLength={2} maxLength={100} autoComplete="shipping address-level1" className="field" value={destination.region} onChange={setField("region")} />
              </label>
              <label className="grid gap-1 text-xs font-semibold sm:col-span-2">
                {isDomestic ? "ZIP code *" : "Postal code *"}
                <input required minLength={2} maxLength={20} autoComplete="shipping postal-code" className="field" value={destination.postal_code} onChange={setField("postal_code")} />
              </label>
            </div>
            <p className="mt-2.5 text-xs text-muted-foreground">
              {isDomestic
                ? "Our team will measure the package and confirm shipping cost before any payment."
                : "International requests are reviewed manually for destination allowlist, export/hazmat eligibility, carrier rates, and duties/taxes before any payment."}
            </p>
          </fieldset>

          {!isDomestic && (
            <div className="rounded-lg border border-border bg-surface p-3.5">
              <label className="grid gap-1 text-xs font-semibold">
                Preferred display currency
                <select className="field" value={preferredCurrency} onChange={(e) => onPreferredCurrencyChange(e.target.value)}>
                  {fiatCurrencies.map((c) => (
                    <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
                  ))}
                </select>
              </label>
              <p className="mt-1.5 text-xs text-muted-foreground">{currencyNotice}</p>
            </div>
          )}

          <details className="rounded-lg border border-border p-3.5">
            <summary className="cursor-pointer text-xs font-semibold text-primary">
              Package estimate (optional — staff will measure)
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="grid gap-1 text-xs">
                Weight
                <input type="number" min="0.001" step="any" className="field" value={packageDetails.weight} onChange={(e) => onPackageDetailsChange({ ...packageDetails, weight: e.target.value })} />
              </label>
              <label className="grid gap-1 text-xs">
                Weight unit
                <select className="field" value={packageDetails.weight_unit} onChange={(e) => onPackageDetailsChange({ ...packageDetails, weight_unit: e.target.value })}>
                  <option value="lb">lb</option>
                  <option value="kg">kg</option>
                </select>
              </label>
              <label className="grid gap-1 text-xs">
                Dimension unit
                <select className="field" value={packageDetails.dimension_unit} onChange={(e) => onPackageDetailsChange({ ...packageDetails, dimension_unit: e.target.value })}>
                  <option value="in">inches</option>
                  <option value="cm">cm</option>
                </select>
              </label>
              {(["length", "width", "height"] as const).map((key) => (
                <label key={key} className="grid gap-1 text-xs capitalize">
                  {key}
                  <input type="number" min="0.001" step="any" className="field" value={packageDetails[key]} onChange={(e) => onPackageDetailsChange({ ...packageDetails, [key]: e.target.value })} />
                </label>
              ))}
            </div>
          </details>
        </div>
      )}

      <label className="mt-3 grid gap-1 text-xs font-semibold">
        {delivery === "pickup" ? "Order notes (optional)" : "Delivery instructions (optional)"}
        <textarea maxLength={500} className="field h-16 py-2" value={notes} onChange={(e) => onNotesChange(e.target.value)} />
      </label>
    </div>
  );
}