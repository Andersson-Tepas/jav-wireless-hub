import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CheckoutDelivery, emptyDestination, type PackageEstimate } from "@/components/checkout-delivery";
import { CheckoutSummary } from "@/components/checkout-summary";
import type { CartItem } from "@/lib/cart";
import { extractCustomerPrefill, mergeCustomerPrefill, type CustomerFormFields } from "@/lib/checkout-prefill";
import { currencyNotice } from "@/lib/currency-reference";
import { DEFAULT_DOMESTIC_PROCESSOR_RATES } from "@/lib/payment-fees";

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) => (
      <a href={to} className={className}>{children}</a>
    ),
  };
});

const sampleItem: CartItem = {
  id: "11111111-1111-4111-8111-111111111111",
  variant_id: "22222222-2222-4222-8222-222222222222",
  name: "Samsung Galaxy S23+",
  price: 653.29,
  base_price: 630,
  image: "phone-graphite",
  quantity: 1,
  stock: 2,
  color_snapshot: "Phantom Black",
  storage_snapshot: "512 GB",
};

const emptyPkg: PackageEstimate = { weight: "", weight_unit: "lb", length: "", width: "", height: "", dimension_unit: "in" };

describe("logged-in customer prefill", () => {
  it("prefills available name, email, phone, and currency from profile and auth metadata without overwriting manual edits", () => {
    const prefill = extractCustomerPrefill(
      {
        email: "maria@example.es",
        phone: "+16465550000",
        user_metadata: { full_name: "Maria Gomez", preferred_currency: "EUR" },
      },
      { full_name: "Maria Profile", email: "maria@example.es", phone: "(646) 555-1212" },
    );
    expect(prefill).toEqual({
      customer_name: "Maria Profile",
      email: "maria@example.es",
      phone: "(646) 555-1212",
      preferred_currency: "EUR",
    });

    const current: CustomerFormFields = { customer_name: "Manual Name", email: "", phone: "", address: "", notes: "" };
    const touched = new Set<keyof CustomerFormFields>(["customer_name"]);
    expect(mergeCustomerPrefill(current, prefill, touched)).toEqual({
      customer_name: "Manual Name",
      email: "maria@example.es",
      phone: "(646) 555-1212",
      address: "",
      notes: "",
    });
  });

  it("returns empty fields and USD for guest visitors", () => {
    expect(extractCustomerPrefill(null)).toEqual({
      customer_name: "",
      email: "",
      phone: "",
      preferred_currency: "USD",
    });
  });
});

describe("unified checkout order summary", () => {
  it("allows editing quantity within stock, removing items, and keeps Grand total at $653.29 across payment methods", () => {
    const onSetQty = vi.fn();
    const onRemove = vi.fn();
    const { rerender } = render(
      <CheckoutSummary
        items={[sampleItem]}
        delivery="pickup"
        payment="card"
        domesticRates={DEFAULT_DOMESTIC_PROCESSOR_RATES}
        commonPricingReady={true}
        sending={false}
        priceNotice=""
        error=""
        onSetQty={onSetQty}
        onRemove={onRemove}
      />,
    );

    expect(screen.getByText("Samsung Galaxy S23+")).toBeTruthy();
    expect(screen.getByText("Phantom Black / 512 GB")).toBeTruthy();
    expect(screen.getByText("$653.29 each")).toBeTruthy();
    expect(screen.getByTestId("checkout-grand-total").textContent).toBe("$653.29");
    expect(screen.getByText("$19.25")).toBeTruthy();
    expect(screen.getByText("No additional charge to you.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Decrease quantity for Samsung Galaxy S23+" })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "Increase quantity for Samsung Galaxy S23+" }));
    expect(onSetQty).toHaveBeenCalledWith(`${sampleItem.id}:${sampleItem.variant_id}`, 2);

    fireEvent.click(screen.getByRole("button", { name: "Remove Samsung Galaxy S23+" }));
    expect(onRemove).toHaveBeenCalledWith(`${sampleItem.id}:${sampleItem.variant_id}`);

    rerender(
      <CheckoutSummary
        items={[{ ...sampleItem, quantity: 2 }]}
        delivery="pickup"
        payment="paypal"
        domesticRates={DEFAULT_DOMESTIC_PROCESSOR_RATES}
        commonPricingReady={true}
        sending={false}
        priceNotice=""
        error=""
        onSetQty={onSetQty}
        onRemove={onRemove}
      />,
    );
    expect(screen.getByRole("button", { name: "Increase quantity for Samsung Galaxy S23+" })).toHaveProperty("disabled", true);
    expect(screen.getByText("Max available stock: 2")).toBeTruthy();
    expect(screen.getByTestId("checkout-grand-total").textContent).toBe("$1,306.58");
    expect(screen.getByText("$46.09")).toBeTruthy();
  });

  it("blocks paid pickup before server activation without changing the displayed common total", () => {
    render(
      <CheckoutSummary
        items={[sampleItem]}
        delivery="pickup"
        payment="card"
        domesticRates={DEFAULT_DOMESTIC_PROCESSOR_RATES}
        commonPricingReady={false}
        sending={false}
        priceNotice=""
        error=""
        onSetQty={vi.fn()}
        onRemove={vi.fn()}
      />,
    );
    expect(screen.getByTestId("checkout-grand-total").textContent).toBe("$653.29");
    expect(screen.getByRole("button", { name: "Confirm and pay" })).toBeDisabled();
    expect(screen.getByTestId("pricing-activation-notice")).toBeTruthy();
  });

  it("omits processing fee estimates for quote-only U.S. and international delivery", () => {
    render(
      <CheckoutSummary
        items={[sampleItem]}
        delivery="international"
        payment="card"
        domesticRates={DEFAULT_DOMESTIC_PROCESSOR_RATES}
        commonPricingReady={false}
        sending={false}
        priceNotice=""
        error=""
        onSetQty={vi.fn()}
        onRemove={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("checkout-processing-info")).toBeNull();
    expect(screen.getByRole("button", { name: "Request delivery quote" })).toBeEnabled();
    expect(screen.getByText(/no payment collected and no inventory reserved today/i)).toBeTruthy();
  });
});

describe("unified checkout delivery options", () => {
  it("shows store pickup address and expands conditional U.S. and international fields", () => {
    const onDeliveryChange = vi.fn();
    const onDestinationChange = vi.fn();
    const { rerender } = render(
      <CheckoutDelivery
        delivery="pickup"
        onDeliveryChange={onDeliveryChange}
        destination={emptyDestination}
        onDestinationChange={onDestinationChange}
        packageDetails={emptyPkg}
        onPackageDetailsChange={vi.fn()}
        preferredCurrency="USD"
        onPreferredCurrencyChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
      />,
    );

    expect(screen.getByText(/61 Pine Aire Dr, Bay Shore, NY 11706/)).toBeTruthy();
    expect(screen.getByText(/shipping and import duties\/taxes are excluded/i)).toBeTruthy();

    rerender(
      <CheckoutDelivery
        delivery="shipping"
        onDeliveryChange={onDeliveryChange}
        destination={{ ...emptyDestination, destination_country: "US" }}
        onDestinationChange={onDestinationChange}
        packageDetails={emptyPkg}
        onPackageDetailsChange={vi.fn()}
        preferredCurrency="USD"
        onPreferredCurrencyChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
      />,
    );
    expect(screen.getByText("U.S. shipping address")).toBeTruthy();
    expect(screen.getByLabelText(/ZIP code/i)).toBeTruthy();
    expect(screen.queryByLabelText(/Preferred display currency/i)).toBeNull();

    rerender(
      <CheckoutDelivery
        delivery="international"
        onDeliveryChange={onDeliveryChange}
        destination={emptyDestination}
        onDestinationChange={onDestinationChange}
        packageDetails={emptyPkg}
        onPackageDetailsChange={vi.fn()}
        preferredCurrency="USD"
        onPreferredCurrencyChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
      />,
    );
    expect(screen.getByText("International destination")).toBeTruthy();
    expect(screen.getByLabelText(/Destination country/i)).toBeTruthy();
    expect(screen.getByLabelText(/Preferred display currency/i)).toBeTruthy();
    expect(screen.getByText(currencyNotice)).toBeTruthy();
  });
});