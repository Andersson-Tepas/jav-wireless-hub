import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { buildAdminCategoryOptions, filterAdminProducts, Products } from "@/components/admin/admin-products";
import type { Product } from "@/lib/catalog";

type AdminCategory = { id: string; name: string; sort: number; description: string | null };

const makeProduct = (overrides: Partial<Product> & Pick<Product, "id" | "name" | "category_id">): Product => ({
  brand: "Apple", model: "Model", capacity: "", price: 199, old_price: null, stock: 3, image: "phone-graphite",
  colors: [], description: "", features: [], specs: [], financing: null, active: true, is_new: false,
  is_featured: false, is_bestseller: false, is_offer: false, color_variants_enabled: false,
  storage_variants_enabled: false, archived_at: null, created_at: "2026-11-27", ...overrides,
});

const categories: AdminCategory[] = [
  { id: "telefonos", name: "Phones", sort: 1, description: null },
  { id: "tablets-ipads", name: "Tablets & iPads", sort: 2, description: null },
  { id: "accesorios", name: "Accessories", sort: 3, description: null },
  { id: "accesorios-legacy", name: "Accessories", sort: 4, description: null },
  { id: "herramientas", name: "Tools", sort: 5, description: null },
];

const products: Product[] = [
  makeProduct({ id: "p-1", name: "iPhone 16", brand: "Apple", model: "A3081", category_id: "telefonos" }),
  makeProduct({ id: "p-2", name: "Galaxy S24", brand: "Samsung", model: "SM-S921", category_id: "telefonos" }),
  makeProduct({ id: "p-3", name: "iPad Air", brand: "Apple", model: "M2", category_id: "tablets-ipads" }),
  makeProduct({ id: "p-4", name: "MagSafe Case", brand: "Apple", model: "Case", category_id: "accesorios" }),
  makeProduct({ id: "p-5", name: "USB-C Cable", brand: "HyperGear", model: "HG-1", category_id: "accesorios-legacy" }),
];

function renderProducts(initialProducts = products, initialCategories = categories) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["admin-products"], initialProducts);
  client.setQueryData(["admin-categories"], initialCategories);
  render(<QueryClientProvider client={client}><Products /></QueryClientProvider>);
  return client;
}

afterEach(cleanup);

describe("admin products category filter helpers", () => {
  it("disambiguates duplicate display labels by category ID without merging counts", () => {
    const opts = buildAdminCategoryOptions(categories, products);
    expect(opts.map((o) => [o.id, o.label, o.count])).toEqual([
      ["telefonos", "Phones", 2],
      ["tablets-ipads", "Tablets & iPads", 1],
      ["accesorios", "Accessories (accesorios)", 1],
      ["accesorios-legacy", "Accessories (accesorios-legacy)", 1],
      ["herramientas", "Tools", 0],
    ]);
  });

  it("filters strictly by category ID and combines with search text", () => {
    expect(filterAdminProducts(products, "telefonos", "").map((p) => p.id)).toEqual(["p-1", "p-2"]);
    expect(filterAdminProducts(products, "telefonos", "apple").map((p) => p.id)).toEqual(["p-1"]);
    expect(filterAdminProducts(products, "accesorios", "").map((p) => p.id)).toEqual(["p-4"]);
    expect(filterAdminProducts(products, "accesorios-legacy", "").map((p) => p.id)).toEqual(["p-5"]);
  });
});

describe("Admin Products category filter UI", () => {
  it("defaults to All categories, filters by exact category ID, and combines with search", () => {
    renderProducts();

    expect(screen.getByRole("button", { name: /All categories \(5\)/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("iPhone 16")).toBeInTheDocument();
    expect(screen.getByText("iPad Air")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Phones \(2\)/ }));
    expect(screen.getByRole("button", { name: /Phones \(2\)/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("iPhone 16")).toBeInTheDocument();
    expect(screen.getByText("Galaxy S24")).toBeInTheDocument();
    expect(screen.queryByText("iPad Air")).not.toBeInTheDocument();
    expect(screen.queryByText("MagSafe Case")).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox", { name: "Search products" }), { target: { value: "Samsung" } });
    expect(screen.getByText("Galaxy S24")).toBeInTheDocument();
    expect(screen.queryByText("iPhone 16")).not.toBeInTheDocument();
  });

  it("keeps duplicate-label categories separate and supports empty state reset", () => {
    renderProducts();

    fireEvent.click(screen.getByRole("button", { name: /Accessories \(accesorios\) \(1\)/ }));
    expect(screen.getByText("MagSafe Case")).toBeInTheDocument();
    expect(screen.queryByText("USB-C Cable")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Tools \(0\)/ }));
    expect(screen.getByText("No products match the current filter.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "All categories" }));
    expect(screen.getByRole("button", { name: /All categories \(5\)/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("iPhone 16")).toBeInTheDocument();
    expect(screen.getByText("USB-C Cable")).toBeInTheDocument();
  });

  it("maintains the selected category when product data refreshes", async () => {
    const client = renderProducts();

    fireEvent.click(screen.getByRole("button", { name: /Phones \(2\)/ }));
    expect(screen.getByText("iPhone 16")).toBeInTheDocument();

    act(() => {
      client.setQueryData(["admin-products"], [
        ...products,
        makeProduct({ id: "p-6", name: "Pixel 9", brand: "Google", model: "G9", category_id: "telefonos" }),
      ]);
    });

    expect(await screen.findByRole("button", { name: /Phones \(3\)/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Pixel 9")).toBeInTheDocument();
    expect(screen.queryByText("iPad Air")).not.toBeInTheDocument();
  });

  it("hides archived products from Catalog by default, preserves inactive drafts, and disables toggles in Archived view", () => {
    const mixed: Product[] = [
      ...products,
      makeProduct({ id: "p-draft", name: "Draft Phone", brand: "Nokia", model: "G10", category_id: "telefonos", active: false, archived_at: null }),
      makeProduct({ id: "p-arch", name: "Archived Phone", brand: "Motorola", model: "Edge", category_id: "telefonos", active: false, archived_at: "2026-11-28T15:00:00Z" }),
    ];
    renderProducts(mixed);

    // Catalog view includes inactive non-archived draft, excludes archived product
    expect(screen.getByRole("button", { name: /Catalog \(6\)/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Archived \(1\)/ })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Draft Phone")).toBeInTheDocument();
    expect(screen.queryByText("Archived Phone")).not.toBeInTheDocument();

    // Switch to Archived view: archived product shown, checkboxes disabled, Restore shown instead of Edit/Delete
    fireEvent.click(screen.getByRole("button", { name: /Archived \(1\)/ }));
    expect(screen.getByText("Archived Phone")).toBeInTheDocument();
    expect(screen.queryByText("iPhone 16")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    for (const cb of screen.getAllByRole("checkbox")) expect(cb).toBeDisabled();
  });
});