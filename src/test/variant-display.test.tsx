import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductDialog } from "@/components/product-catalog";
import { CartProvider } from "@/lib/cart";
import type { Product } from "@/lib/catalog";
import { variantsQuery } from "@/lib/variant-queries";
import type { Variant } from "@/lib/variants";

const product = (stock: number): Product => ({
  id: crypto.randomUUID(), name: "Test Phone", brand: "Apple", model: "Test", category_id: "telefonos",
  capacity: "", price: 499.99, old_price: null, stock, image: "phone-graphite", colors: [], description: "",
  features: [], specs: [], financing: null, active: true, is_new: false, is_featured: false, is_bestseller: false,
  is_offer: false, color_variants_enabled: false, storage_variants_enabled: true, created_at: "2026-11-27",
  archived_at: null,
});

const variant = (productId: string, storage: string, stock: number): Variant => ({
  id: crypto.randomUUID(), product_id: productId, color_name: null, color_hex: null, storage, stock,
  image: null, active: true, price_override: null, created_at: "2026-11-27",
});

function renderDialog(p: Product, variants: Variant[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(variantsQuery(p.id).queryKey, variants);
  const onClose = vi.fn();
  render(<QueryClientProvider client={client}><CartProvider><ProductDialog product={p} onClose={onClose} /></CartProvider></QueryClientProvider>);
  return onClose;
}

afterEach(cleanup);

describe("customer-facing variant labels and zero-stock inquiries", () => {
  it("selects configured zero-stock choices for inquiry but never enables add to cart", () => {
    const p = product(0);
    renderDialog(p, [variant(p.id, "256 GB (label)", 0), variant(p.id, "Storage to be confirmed", 0)]);

    fireEvent.click(screen.getByRole("button", { name: "256 GB — Confirm availability" }));
    expect(screen.getByRole("button", { name: "Add to cart" })).toBeDisabled();
    expect(screen.getByText("Unavailable — Ask about availability")).toBeInTheDocument();
    const capacityInquiry = screen.getByRole("link", { name: "Ask about availability" });
    expect(decodeURIComponent(capacityInquiry.getAttribute("href") ?? "")).toContain("256 GB");
    expect(decodeURIComponent(capacityInquiry.getAttribute("href") ?? "")).not.toContain("(label)");
    expect(decodeURIComponent(capacityInquiry.getAttribute("href") ?? "")).toContain("Please confirm availability");

    fireEvent.click(screen.getByRole("button", { name: "Ask store — Confirm availability" }));
    expect(screen.getByRole("button", { name: "Add to cart" })).toBeDisabled();
    const unknownInquiry = decodeURIComponent(screen.getByRole("link", { name: "Ask about availability" }).getAttribute("href") ?? "");
    expect(unknownInquiry).toContain("Ask store");
    expect(unknownInquiry).toContain("Please confirm the exact option and availability");
    expect(unknownInquiry).not.toContain("Storage to be confirmed");
  });

  it("preserves the normal positive-stock variant purchase flow", () => {
    const p = product(2);
    const onClose = renderDialog(p, [variant(p.id, "128 GB", 2)]);
    fireEvent.click(screen.getByRole("button", { name: "128 GB" }));
    expect(screen.getByText("Only 2 left")).toBeInTheDocument();
    const add = screen.getByRole("button", { name: "Add to cart" });
    expect(add).toBeEnabled();
    fireEvent.click(add);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps storage labels compact with legend, preserves numeric order, and toggles details view with keyboard focus", () => {
    const p: Product = {
      ...product(5),
      name: "Ultra Long Flagship Smartphone Name 5G Unlocked Edition",
      color_variants_enabled: true,
      storage_variants_enabled: true,
      description: "Full detailed description with display specs and battery life details.",
      features: ["OLED Display", "5G Ready"],
      specs: [{ label: "Chip", value: "A18" }, { label: "Screen", value: "6.1 in" }],
      financing: "Ask in store about payment plans.",
    };
    const variants: Variant[] = [
      { ...variant(p.id, "1 TB", 0), color_name: "Black", color_hex: "#171717" },
      { ...variant(p.id, "128 GB", 3), color_name: "Black", color_hex: "#171717" },
      { ...variant(p.id, "256 GB", 2), color_name: "Blue", color_hex: "#1D4ED8" },
      { ...variant(p.id, "64 GB", 0), color_name: "Blue", color_hex: "#1D4ED8" },
    ];
    renderDialog(p, variants);

    const storageButtons = screen.getAllByRole("button").filter(b => /^(64 GB|128 GB|256 GB|1 TB)$/.test(b.textContent ?? ""));
    expect(storageButtons.map(b => b.textContent)).toEqual(["64 GB", "128 GB", "256 GB", "1 TB"]);
    expect(screen.getByText("Dashed options require confirming availability with the store.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Color Black" }));
    fireEvent.click(screen.getByRole("button", { name: "128 GB" }));
    expect(screen.getByText("3 units in stock")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to cart" })).toBeEnabled();

    const detailsBtn = screen.getByRole("button", { name: "Product details & specifications" });
    fireEvent.click(detailsBtn);

    const backBtn = screen.getByRole("button", { name: "Back" });
    expect(document.activeElement).toBe(backBtn);
    expect(screen.getByText("OLED Display")).toBeInTheDocument();
    expect(screen.getByText("A18")).toBeInTheDocument();
    expect(screen.getByText("Ask in store about payment plans.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to cart" })).toBeEnabled();

    fireEvent.click(backBtn);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Product details & specifications" }));
    expect(screen.getByText("3 units in stock")).toBeInTheDocument();
  });

  it("supports non-variant products with fixed color/capacity and details view", () => {
    const p: Product = {
      ...product(4),
      name: "Standard Charger",
      color_variants_enabled: false,
      storage_variants_enabled: false,
      colors: ["Black"],
      capacity: "65W USB-C",
      description: "Compact fast charger.",
      features: ["Fast Charge"],
      specs: [{ label: "Output", value: "65W" }],
    };
    const onClose = renderDialog(p, []);

    expect(screen.getByText("Black")).toBeInTheDocument();
    expect(screen.getByText("65W USB-C")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Product details & specifications" }));
    expect(screen.getByText("Fast Charge")).toBeInTheDocument();
    expect(screen.getByText("65W")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Add to cart" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
