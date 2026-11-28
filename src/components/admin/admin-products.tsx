import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileArchive, Pencil, Plus, RotateCcw, Trash2, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { localizeProduct, type Product } from "@/lib/catalog";
import { uploadProductImage } from "@/lib/admin.functions";
import { money } from "@/lib/cart";
import { productImage } from "@/lib/site-data";
import { Field, fmt, lowStockFrom, useAdminCategories, useAdminProducts, useInvalidate, useLowStock } from "./shared";
import { ProductVariants, VariantInventory } from "./product-variants";
import { hasVariants } from "@/lib/variants";
import { ZipProductImporter } from "./zip-product-importer";

type Draft = {
  name: string; brand: string; model: string; category_id: string; price: string; old_price: string; stock: string;
  colors: string; capacity: string; description: string; features: string; specs: string; financing: string; image: string;
  is_featured: boolean; is_bestseller: boolean; is_new: boolean; is_offer: boolean; active: boolean;
};

const toDraft = (p?: Product): Draft => ({
  name: p?.name ?? "", brand: p?.brand ?? "", model: p?.model ?? "", category_id: p?.category_id ?? "telefonos",
  price: p ? String(p.price) : "", old_price: p?.old_price != null ? String(p.old_price) : "", stock: p ? String(p.stock) : "0",
  colors: p?.colors.join(", ") ?? "", capacity: p?.capacity ?? "", description: p?.description ?? "",
  features: p?.features.join("\n") ?? "",
  specs: Array.isArray(p?.specs) ? (p.specs as { label: string; value: string }[]).map((s) => `${s.label}: ${s.value}`).join("\n") : "",
  financing: p?.financing ?? "", image: p?.image ?? "",
  is_featured: p?.is_featured ?? false, is_bestseller: p?.is_bestseller ?? false, is_new: p?.is_new ?? true, is_offer: p?.is_offer ?? false, active: p?.active ?? true,
});

const fromDraft = (d: Draft) => ({
  name: d.name.trim(), brand: d.brand.trim(), model: d.model.trim(), category_id: d.category_id,
  price: Number(d.price), old_price: d.old_price ? Number(d.old_price) : null, stock: Math.max(0, Math.floor(Number(d.stock) || 0)),
  colors: d.colors.split(",").map((s) => s.trim()).filter(Boolean), capacity: d.capacity.trim(), description: d.description.trim(),
  features: d.features.split("\n").map((s) => s.trim()).filter(Boolean),
  specs: d.specs.split("\n").map((l) => { const i = l.indexOf(":"); return i > 0 ? { label: l.slice(0, i).trim(), value: l.slice(i + 1).trim() } : null; }).filter(Boolean),
  financing: d.financing.trim() || null, image: d.image.trim(),
  is_featured: d.is_featured, is_bestseller: d.is_bestseller, is_new: d.is_new, is_offer: d.is_offer, active: d.active,
});

export type AdminCategoryOption = { id: string; label: string; count: number };

export function buildAdminCategoryOptions(cats: { id: string; name: string }[], products: Product[]): AdminCategoryOption[] {
  const productCounts = new Map<string, number>();
  for (const p of products) productCounts.set(p.category_id, (productCounts.get(p.category_id) ?? 0) + 1);
  const labelCounts = new Map<string, number>();
  for (const c of cats) {
    const key = (c.name.trim() || c.id).toLowerCase();
    labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
  }
  return cats.map((c) => {
    const base = c.name.trim() || c.id;
    const label = (labelCounts.get(base.toLowerCase()) ?? 0) > 1 ? `${base} (${c.id})` : base;
    return { id: c.id, label, count: productCounts.get(c.id) ?? 0 };
  });
}

export function filterAdminProducts(products: Product[], categoryId: string, search: string): Product[] {
  const q = search.trim().toLowerCase();
  return products.filter((p) => {
    if (categoryId !== "all" && p.category_id !== categoryId) return false;
    if (!q) return true;
    return `${localizeProduct(p).name} ${p.brand} ${p.model}`.toLowerCase().includes(q);
  });
}

export function Products() {
  const { data = [] } = useAdminProducts();
  const { data: cats = [] } = useAdminCategories();
  const invalidate = useInvalidate();
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [importingZip, setImportingZip] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [viewMode, setViewMode] = useState<"catalog" | "archived">("catalog");
  const refresh = () => invalidate("admin-products", "products", "admin-inventory", "product-variants");
  const catalogProducts = useMemo(() => data.filter((p) => !p.archived_at), [data]);
  const archivedProducts = useMemo(() => data.filter((p) => Boolean(p.archived_at)), [data]);
  const visiblePool = viewMode === "archived" ? archivedProducts : catalogProducts;
  const categoryOptions = useMemo(() => buildAdminCategoryOptions(cats, visiblePool), [cats, visiblePool]);
  const categoryLabels = useMemo(() => new Map(categoryOptions.map((c) => [c.id, c.label])), [categoryOptions]);
  const activeCategory = categoryId === "all" ? undefined : categoryOptions.find((c) => c.id === categoryId);
  const list = useMemo(() => filterAdminProducts(visiblePool, categoryId, filter), [visiblePool, categoryId, filter]);
  const hasActiveFilter = categoryId !== "all" || filter.trim() !== "";

  async function remove(p: Product) {
    if (!confirm(`Remove "${p.name}" from the catalog?\n\nIf it has variants, inventory history, orders, or promotions, it will be archived (hidden from the storefront with all history retained). Otherwise it will be permanently deleted.`)) return;
    setBusyId(p.id);
    const { data: res, error } = await supabase.rpc("archive_or_delete_product", { _product_id: p.id });
    setBusyId(null);
    if (error) {
      const msg = error.message.includes("Forbidden") ? "Admin permission is required to remove products." : error.message.includes("Product not found") ? "This product was already removed. Refreshing list." : `Could not remove product: ${error.message}`;
      toast.error(msg);
      if (error.message.includes("Product not found")) refresh();
      return;
    }
    const action = (res as { action?: string } | null)?.action;
    toast.success(action === "deleted" ? "Product deleted" : "Product archived");
    refresh();
  }
  async function restore(p: Product) {
    setBusyId(p.id);
    const { error } = await supabase.rpc("restore_archived_product", { _product_id: p.id });
    setBusyId(null);
    if (error) {
      const msg = error.message.includes("Forbidden") ? "Admin permission is required to restore products." : `Could not restore product: ${error.message}`;
      toast.error(msg);
      return;
    }
    toast.success("Product restored as inactive draft");
    refresh();
  }
  async function toggle(p: Product, k: "is_featured" | "is_offer" | "active", v: boolean) {
    if (p.archived_at) { toast.error("Restore this archived product before changing its status"); return; }
    const { error } = await supabase.from("products").update({ [k]: v } as never).eq("id", p.id);
    if (error) toast.error(`Could not save: ${error.message}`); else refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input className="field max-w-sm" placeholder="Search products..." aria-label="Search products" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <Button onClick={() => setEditing("new")}><Plus /> New product</Button>
        <Button variant="outline" onClick={() => setImportingZip(true)}><FileArchive /> Import products (ZIP)</Button>
        <div role="group" aria-label="Product archive view" className="ml-auto flex items-center gap-1.5">
          <button type="button" className="chip" data-active={viewMode === "catalog"} aria-pressed={viewMode === "catalog"} onClick={() => setViewMode("catalog")}>
            Catalog <span className="text-xs opacity-75">({catalogProducts.length})</span>
          </button>
          <button type="button" className="chip" data-active={viewMode === "archived"} aria-pressed={viewMode === "archived"} onClick={() => setViewMode("archived")}>
            Archived <span className="text-xs opacity-75">({archivedProducts.length})</span>
          </button>
        </div>
      </div>
      <div className="space-y-2">
        <div role="group" aria-label="Filter products by category" className="flex flex-wrap items-center gap-2">
          <button type="button" className="chip" data-active={categoryId === "all"} aria-pressed={categoryId === "all"} onClick={() => setCategoryId("all")}>
            All categories <span className="text-xs opacity-75">({visiblePool.length})</span>
          </button>
          {categoryOptions.map((c) => (
            <button key={c.id} type="button" className="chip" data-active={categoryId === c.id} aria-pressed={categoryId === c.id} onClick={() => setCategoryId(c.id)}>
              {c.label} <span className="text-xs opacity-75">({c.count})</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <p aria-live="polite">
            Showing <span className="font-semibold text-foreground">{list.length}</span> of {visiblePool.length} {viewMode === "archived" ? "archived products" : "products"}
            {activeCategory ? <> in <span className="font-semibold text-foreground">{activeCategory.label}</span></> : null}
            {filter.trim() ? <> matching &ldquo;{filter.trim()}&rdquo;</> : null}
          </p>
          {hasActiveFilter && (
            <button type="button" className="font-semibold text-primary underline-offset-4 hover:underline" onClick={() => { setCategoryId("all"); setFilter(""); }}>
              Reset filters
            </button>
          )}
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-surface text-left text-xs uppercase text-muted-foreground"><tr><th className="p-3">Product</th><th>Category</th><th>Price</th><th>Stock</th><th className="text-center">Featured</th><th className="text-center">Sale</th><th className="text-center">Active</th><th /></tr></thead>
          <tbody className="divide-y divide-border">
            {list.map((p) => (
            <tr key={p.id} className={p.active ? "" : "opacity-60"}>
              <td className="flex items-center gap-3 p-3"><img src={productImage(p.image)} alt="" className="size-10 rounded object-cover" /><div><p className="font-semibold">{localizeProduct(p).name}</p><p className="text-xs text-muted-foreground">{p.brand} {p.model}{p.archived_at ? ` · Archived ${fmt(p.archived_at)}` : ""}</p></div></td>
              <td>{categoryLabels.get(p.category_id) ?? p.category_id}</td>
              <td className="font-semibold">{money(Number(p.price))}{p.old_price ? <span className="ml-1 text-xs text-muted-foreground line-through">{money(Number(p.old_price))}</span> : null}</td>
              <td>{p.stock}</td>
              {(["is_featured", "is_offer", "active"] as const).map((k) => <td key={k} className="text-center"><input type="checkbox" aria-label={k} disabled={Boolean(p.archived_at)} className="size-4 accent-primary disabled:cursor-not-allowed disabled:opacity-40" checked={p[k]} onChange={(e) => toggle(p, k, e.target.checked)} /></td>)}
              <td className="whitespace-nowrap pr-3 text-right">
                {p.archived_at ? (
                  <Button size="sm" variant="outline" disabled={busyId === p.id} onClick={() => restore(p)}><RotateCcw className="size-3.5" /> Restore</Button>
                ) : (
                  <><Button size="icon" variant="ghost" aria-label="Edit" onClick={() => setEditing(p)}><Pencil /></Button><Button size="icon" variant="ghost" aria-label="Delete" disabled={busyId === p.id} onClick={() => remove(p)}><Trash2 /></Button></>
                )}
              </td>
            </tr>))}
            {list.length === 0 && (
              <tr>
                <td colSpan={8} className="p-8 text-center">
                  <p className="font-semibold text-foreground">{viewMode === "archived" && !hasActiveFilter ? "No archived products." : "No products match the current filter."}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {viewMode === "archived" && !hasActiveFilter ? "Products with history that are removed from the catalog appear here and can be restored anytime." : activeCategory ? `No products found in ${activeCategory.label}${filter.trim() ? ` for "${filter.trim()}"` : ""}.` : "Try a different search term or reset filters."}
                  </p>
                  {hasActiveFilter && (
                    <div className="mt-3 flex flex-wrap justify-center gap-2">
                      {categoryId !== "all" && <Button size="sm" variant="outline" onClick={() => setCategoryId("all")}>All categories</Button>}
                      {filter.trim() !== "" && <Button size="sm" variant="outline" onClick={() => setFilter("")}>Clear search</Button>}
                    </div>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {editing && <ProductEditor product={editing === "new" ? undefined : editing} cats={cats} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />}
      {importingZip && <ZipProductImporter cats={cats} onClose={() => setImportingZip(false)} onImported={refresh} />}
    </div>
  );
}

function ProductEditor({ product, cats, onClose, onSaved }: { product?: Product | undefined; cats: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const localized = product ? localizeProduct(product) : undefined;
  const initial = toDraft(localized);
  const [d, setD] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const upload = useServerFn(uploadProductImage);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const [pending, setPending] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);

  function pick(f: File | undefined) {
    if (!f) return;
    const okType = ["image/jpeg", "image/png", "image/webp"].includes(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name);
    if (!okType) { toast.error("Invalid file type. Please choose a JPG, JPEG, PNG, or WebP image."); return; }
    if (f.size > 5_000_000) { toast.error("The image is too large. Maximum size is 5 MB."); return; }
    if (preview) URL.revokeObjectURL(preview);
    setPending(f); setPreview(URL.createObjectURL(f));
  }

  async function uploadPending(f: File): Promise<string> {
    const ext = f.name.split(".").pop()?.toLowerCase();
    const type = (["image/jpeg", "image/png", "image/webp"].includes(f.type) ? f.type : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg") as "image/jpeg";
    const buf = new Uint8Array(await f.arrayBuffer());
    let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const r = await upload({ data: { filename: f.name.slice(0, 120), contentType: type, base64: btoa(bin) } });
    return r.url;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const body = fromDraft(d);
    if (pending) {
      try { body.image = await uploadPending(pending); }
      catch { setBusy(false); toast.error("Could not upload the image. Please try again."); return; }
    }
    if (product) {
      const original = toDraft(product);
      if (d.name === initial.name) body.name = original.name.trim();
      if (d.colors === initial.colors) body.colors = original.colors.split(",").map((s) => s.trim()).filter(Boolean);
      if (d.capacity === initial.capacity) body.capacity = original.capacity.trim();
      if (d.description === initial.description) body.description = original.description.trim();
      if (d.features === initial.features) body.features = original.features.split("\n").map((s) => s.trim()).filter(Boolean);
      if (d.specs === initial.specs) body.specs = fromDraft({ ...d, specs: original.specs }).specs;
      if (d.financing === initial.financing) body.financing = original.financing.trim() || null;
    }
    const { stock: _stock, ...withoutStock } = body;
    const { error } = product ? await supabase.from("products").update(hasVariants(product) ? withoutStock : body).eq("id", product.id) : await supabase.from("products").insert(body);
    setBusy(false);
    if (error) { toast.error("Could not save the product"); return; }
    toast.success(product ? "Product updated" : "Product created"); onSaved();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader><DialogTitle>{product ? "Edit product" : "New product"}</DialogTitle></DialogHeader>
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><input required className="field" value={d.name} onChange={(e) => set("name", e.target.value)} /></Field>
          <Field label="Brand"><input className="field" value={d.brand} onChange={(e) => set("brand", e.target.value)} /></Field>
          <Field label="Model"><input className="field" value={d.model} onChange={(e) => set("model", e.target.value)} /></Field>
          <Field label="Category"><select className="field" value={d.category_id} onChange={(e) => set("category_id", e.target.value)}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Capacity / size"><input className="field" value={d.capacity} onChange={(e) => set("capacity", e.target.value)} /></Field>
          <Field label="Price (USD)"><input required type="number" min={0} step="0.01" className="field" value={d.price} onChange={(e) => set("price", e.target.value)} /></Field>
          <Field label="Previous price (for sales)"><input type="number" min={0} step="0.01" className="field" value={d.old_price} onChange={(e) => set("old_price", e.target.value)} /></Field>
          <Field label="Stock"><input disabled={!!product && hasVariants(product)} required type="number" min={0} className="field" value={d.stock} onChange={(e) => set("stock", e.target.value)} /></Field>
          <Field label="Colors (comma-separated)"><input className="field" value={d.colors} onChange={(e) => set("colors", e.target.value)} /></Field>
          <Field label="Description" className="sm:col-span-2"><textarea className="field h-24 py-2" value={d.description} onChange={(e) => set("description", e.target.value)} /></Field>
          <Field label="Features (one per line)"><textarea className="field h-28 py-2" value={d.features} onChange={(e) => set("features", e.target.value)} /></Field>
          <Field label="Specifications (Label: value)"><textarea className="field h-28 py-2" value={d.specs} onChange={(e) => set("specs", e.target.value)} /></Field>
          <Field label="Financing (optional)" className="sm:col-span-2"><input className="field" value={d.financing} onChange={(e) => set("financing", e.target.value)} /></Field>
          <div className="sm:col-span-2">
            <p className="mb-1 text-sm font-semibold">Image</p>
            <label
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
              className={`flex cursor-pointer flex-col items-center gap-3 rounded-lg border-2 border-dashed p-4 text-center sm:flex-row sm:text-left ${drag ? "border-primary bg-primary/5" : "border-border"}`}
            >
              <img src={preview ?? productImage(d.image)} alt="Product preview" className="size-24 rounded-lg border border-border object-cover" />
              <div className="grid gap-1 text-sm">
                <span className="inline-flex w-fit items-center gap-2 rounded-md border border-border px-3 py-1.5 font-semibold"><Upload className="size-4" /> {d.image || preview ? "Replace image" : "Upload image"}</span>
                <span className="text-muted-foreground">{pending ? pending.name : "Drag and drop or choose a file"} · JPG, PNG or WebP, up to 5 MB</span>
                {pending && <span className="text-xs text-muted-foreground">Will upload when you save.</span>}
              </div>
              <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" disabled={busy} className="sr-only" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          </div>
          <div className="flex flex-wrap gap-4 text-sm font-semibold sm:col-span-2">
            {([["is_featured", "Featured"], ["is_bestseller", "Best seller"], ["is_new", "New"], ["is_offer", "Sale"], ["active", "Active (visible)"]] as const).map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-primary" checked={d[k]} onChange={(e) => set(k, e.target.checked)} />{l}</label>)}
          </div>
          <div className="sm:col-span-2">{product ? <ProductVariants product={product} onSaved={onSaved} /> : <p className="text-xs text-muted-foreground">Save the product first to configure confirmed variants.</p>}</div>
          <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving..." : "Save"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Inventory() {
  const { data: products = [] } = useAdminProducts();
  const { data: settings } = useLowStock();
  const invalidate = useInvalidate();
  const low = lowStockFrom(settings);
  const [view, setView] = useState<"all" | "low" | "out">("all");
  const { data: moves = [] } = useQuery({ queryKey: ["admin-inventory"], queryFn: async () => (await supabase.from("inventory_movements").select("*, products(name)").order("created_at", { ascending: false }).limit(100)).data ?? [] });
  const liveProducts = useMemo(() => products.filter((p) => !p.archived_at), [products]);
  const list = liveProducts.filter((p) => view === "all" || (view === "low" ? p.stock > 0 && p.stock <= low : p.stock === 0));

  async function adjust(p: Product, delta: number) {
    if (!delta) return;
    const next = p.stock + delta;
    if (next < 0) { toast.error("Stock cannot be negative"); return; }
    const { error } = await supabase.rpc("adjust_product_inventory", { _product_id: p.id, _delta: delta, _expected_stock: p.stock });
    if (error) { toast.error("Could not update"); return; }
    toast.success(delta > 0 ? "Stock received" : "Stock removed"); invalidate("admin-products", "admin-inventory", "products");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {([["all", `All (${liveProducts.length})`], ["low", `Low stock ≤ ${low} (${liveProducts.filter((p) => p.stock > 0 && p.stock <= low).length})`], ["out", `Out of stock (${liveProducts.filter((p) => p.stock === 0).length})`]] as const).map(([k, l]) => <button key={k} type="button" className="chip" data-active={view === k} onClick={() => setView(k)}>{l}</button>)}
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-surface text-left text-xs uppercase text-muted-foreground"><tr><th className="p-3">Product</th><th>In stock</th><th>Record stock in / out</th></tr></thead>
          <tbody className="divide-y divide-border">{list.map((p) => <InventoryRow key={p.id} p={p} low={low} onAdjust={adjust} />)}</tbody>
        </table>
      </div>
      <div>
        <h2 className="mb-2 font-bold text-primary">Recent inventory activity</h2>
        <ul className="divide-y divide-border rounded-xl border border-border text-sm">
          {moves.map((m) => <li key={m.id} className="flex flex-wrap justify-between gap-2 p-3"><span><strong className={m.kind === "out" ? "text-accent" : "text-success"}>{m.kind === "out" ? "−" : "+"}{m.quantity}</strong> {(m.products as { name: string } | null)?.name ?? "Product"} · {m.variant_label ? `${m.variant_label} · ` : ""}{m.reason}</span><span className="text-muted-foreground">Remaining: {m.stock_after} · {m.created_by_email ?? "system"} · {fmt(m.created_at)}</span></li>)}
          {!moves.length && <li className="p-3 text-muted-foreground">No inventory activity.</li>}
        </ul>
      </div>
    </div>
  );
}

function InventoryRow({ p, low, onAdjust }: { p: Product; low: number; onAdjust: (p: Product, d: number) => void }) {
  const [qty, setQty] = useState("1");
  const n = Math.max(0, Math.floor(Number(qty) || 0));
  return (
    <tr>
      <td className="p-3 font-semibold">{localizeProduct(p).name}</td>
      <td><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${p.stock === 0 ? "bg-accent/10 text-accent" : p.stock <= low ? "bg-surface text-foreground" : "text-success"}`}>{p.stock === 0 ? "Out of stock" : p.stock}</span></td>
      <td className="py-2">{hasVariants(p) ? <VariantInventory product={p} /> : <div className="flex gap-2"><input type="number" min={1} className="field h-9 w-20" value={qty} onChange={(e) => setQty(e.target.value)} /><Button size="sm" variant="outline" onClick={() => onAdjust(p, n)}>+ Stock in</Button><Button size="sm" variant="outline" onClick={() => onAdjust(p, -n)}>− Stock out</Button></div>}</td>
    </tr>
  );
}
