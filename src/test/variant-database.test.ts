// @vitest-environment node
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { beforeAll, afterAll, describe, expect, it } from "vitest";

const url = process.env["VARIANT_TEST_DATABASE_URL"];
// Never point this suite at the managed app database. Its fixture creates a fresh local schema.
if (url && !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("Variant tests require an isolated localhost database");
const db = postgres(url ?? "postgres://postgres@127.0.0.1:55432/postgres", { max: 6 });
const adminId = "00000000-0000-4000-8000-000000000001";
type Line = { id: string; quantity: number; variant_id?: string };
const input = (items: Line[], key = crypto.randomUUID()) => ({ checkout_key: key, customer_name: "Fixture", email: "fixture@example.invalid", phone: "5551234567", delivery_method: "pickup", payment_method: "card", items });
async function product(stock = 3) {
  const [p] = await db`insert into public.products(name,stock,price) values('Local fixture',${stock},25) returning id`;
  if (!p) throw new Error("Missing fixture");
  return String(p["id"]);
}
const combination = (color: string | null, storage: string | null, stock: number) => ({ color_name: color, color_hex: null, storage, stock, image: null, active: true });
async function configure(id: string, color: boolean, storage: boolean, rows: (ReturnType<typeof combination> & { price_override?: number | null })[], expected: number) {
  return db.begin(async sql => {
    await sql`select set_config('request.jwt.claim.sub',${adminId},true)`;
    await sql`select configure_product_variants(${id}::uuid,${color},${storage},${sql.json(rows)},${expected})`;
  });
}
async function order(data: ReturnType<typeof input>) {
  const [row] = await db`select create_order_atomic(${db.json(data)}) as result`;
  return row?.["result"] as { order: { id: string; total: number }; items: { color_snapshot: string | null; storage_snapshot: string | null; quantity: number; price: number }[]; reused: boolean };
}
async function stock(id: string) {
  const [p] = await db`select stock from products where id=${id}::uuid`;
  return Number(p?.["stock"]);
}
describe.skipIf(!url)("actual PostgreSQL variant transactions (isolated fixtures)", () => {
  beforeAll(async () => {
    await db.unsafe(await readFile("src/test/fixtures/variant-database.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0006_opt_in_product_variants.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0007_variant_inventory_write_guards.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0008_variant_configuration_and_notification_guards.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0009_guard_initial_variant_bulk_config.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0010_variant_price_overrides.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0011_product_archive_and_safe_delete.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0012_international_product_quotes.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0013_draft_international_quote_margin.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0014_international_quote_lifecycle_guard.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0015_fix_international_quote_product_lock.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0016_restrict_international_quote_trigger_functions.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0017_concurrent_international_quote_idempotency.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0018_delivery_quote_scope_and_common_pricing.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0019_delivery_review_and_verified_payment_guards.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0020_protect_provider_proof_on_order_insert.sql", "utf8"));
    await db.unsafe(await readFile("drizzle/migrations/0021_retire_domestic_common_pricing.sql", "utf8"));
    await db`insert into user_roles(user_id,role) values(${adminId}::uuid,'admin')`;
    await db.unsafe("GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role; GRANT SELECT ON products TO anon,authenticated; ALTER TABLE products ENABLE ROW LEVEL SECURITY;");
  });
  afterAll(async () => { await db.end(); });
  it("creates legacy orders with authoritative price, sums duplicate lines, and retains null variant snapshots", async () => {
    const id = await product(4);
    const r = await order(input([{ id, quantity: 1 }, { id, quantity: 2 }]));
    expect(await stock(id)).toBe(1); expect(Number(r.order.total)).toBe(75);
    expect(r.items).toHaveLength(1); expect(r.items[0]?.quantity).toBe(3); expect(r.items[0]?.color_snapshot).toBeNull();
  });
  it("enables color-only with exact reconciliation and stores selection snapshot", async () => {
    const id = await product(3); await configure(id, true, false, [combination("Black", null, 2), combination("White", null, 1)], 3);
    expect(await stock(id)).toBe(3);
    const [v] = await db`select id from product_variants where product_id=${id}::uuid and color_name='Black'`;
    const r = await order(input([{ id, variant_id: String(v?.["id"]), quantity: 1 }]));
    expect(r.items[0]?.color_snapshot).toBe("Black"); expect(r.items[0]?.storage_snapshot).toBeNull(); expect(await stock(id)).toBe(2);
  });
  it("enables storage-only without inferring color", async () => {
    const id = await product(2); await configure(id, false, true, [combination(null, "128 GB", 2)], 2);
    const [v] = await db`select id from product_variants where product_id=${id}::uuid`;
    const r = await order(input([{ id, variant_id: String(v?.["id"]), quantity: 1 }]));
    expect(r.items[0]?.storage_snapshot).toBe("128 GB"); expect(r.items[0]?.color_snapshot).toBeNull();
  });
  it("rejects wrong stock reconciliation and rolls back configuration", async () => {
    const id = await product(3);
    await expect(configure(id, true, false, [combination("Black", null, 2)], 3)).rejects.toThrow("Allocate exactly");
    expect(await stock(id)).toBe(3);
    const [p] = await db`select color_variants_enabled from products where id=${id}::uuid`; expect(p?.["color_variants_enabled"]).toBe(false);
  });
  it("rejects missing, foreign, inactive and zero-stock variants", async () => {
    const id = await product(2); await configure(id, true, true, [combination("Black", "128 GB", 2), combination("White", "256 GB", 0)], 2);
    await expect(order(input([{ id, quantity: 1 }]))).rejects.toThrow("valid variant");
    await expect(order(input([{ id, variant_id: crypto.randomUUID(), quantity: 1 }]))).rejects.toThrow("valid variant");
    const [zero] = await db`select id from product_variants where product_id=${id}::uuid and stock=0`;
    await expect(order(input([{ id, variant_id: String(zero?.["id"]), quantity: 1 }]))).rejects.toThrow("Insufficient stock");
    const foreign = await product(1); await configure(foreign, true, false, [combination("Red", null, 1), combination("Blue", null, 0)], 1);
    const [v] = await db`select id from product_variants where product_id=${foreign}::uuid and color_name='Red'`;
    await expect(order(input([{ id, variant_id: String(v?.["id"]), quantity: 1 }]))).rejects.toThrow("valid variant");
    await configure(foreign, true, false, [{ ...combination("Red", null, 1), active: false }, combination("Blue", null, 1)], 1);
    await expect(order(input([{ id: foreign, variant_id: String(v?.["id"]), quantity: 1 }]))).rejects.toThrow("valid variant");
  });
  it("prevents concurrent variant oversell with real row locks", async () => {
    const id = await product(1); await configure(id, true, false, [combination("Black", null, 1)], 1);
    const [v] = await db`select id from product_variants where product_id=${id}::uuid`;
    const requests = await Promise.allSettled([order(input([{ id, variant_id: String(v?.["id"]), quantity: 1 }])), order(input([{ id, variant_id: String(v?.["id"]), quantity: 1 }]))]);
    expect(requests.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(requests.filter(r => r.status === "rejected")).toHaveLength(1);
    expect(await stock(id)).toBe(0);
    const [audit] = await db`select count(*) as n from inventory_movements where product_id=${id}::uuid and variant_id=${v?.["id"]}::uuid and kind='out'`; expect(Number(audit?.["n"])).toBe(1);
  });
  it("prevents concurrent legacy oversell", async () => {
    const id = await product(1);
    const r = await Promise.allSettled([order(input([{ id, quantity: 1 }])), order(input([{ id, quantity: 1 }]))]);
    expect(r.filter(x => x.status === "fulfilled")).toHaveLength(1); expect(await stock(id)).toBe(0);
  });
  it("reuses concurrent/retried checkout key without a second deduction", async () => {
    const id = await product(3); const data = input([{ id, quantity: 1 }]);
    const [a, b] = await Promise.all([order(data), order(data)]);
    expect(a.order.id).toBe(b.order.id); expect(await stock(id)).toBe(2);
    await expect(order({ ...data, items: [{ id, quantity: 2 }] })).rejects.toThrow("different details");
  });
  it("rolls back all deductions when a later item is out of stock", async () => {
    const a = await product(2); const b = await product(0);
    await expect(order(input([{ id: a, quantity: 1 }, { id: b, quantity: 1 }]))).rejects.toThrow("Insufficient stock");
    expect(await stock(a)).toBe(2); expect(await stock(b)).toBe(0);
  });
  it("disabling preserves aggregate stock, variant rows and historical snapshots", async () => {
    const id = await product(2); await configure(id, true, false, [combination("Gold", null, 2)], 2);
    const [v] = await db`select id from product_variants where product_id=${id}::uuid`;
    const r = await order(input([{ id, variant_id: String(v?.["id"]), quantity: 1 }]));
    await configure(id, false, false, [], 1); expect(await stock(id)).toBe(1);
    const [retained] = await db`select active from product_variants where id=${v?.["id"]}::uuid`; expect(retained?.["active"]).toBe(false);
    const [snapshot] = await db`select color_snapshot from order_items where order_id=${r.order.id}::uuid`; expect(snapshot?.["color_snapshot"]).toBe("Gold");
  });
  it("guards direct aggregate/enable writes, negative variant stock and stale adjustments", async () => {
    const id = await product(2); await configure(id, true, false, [combination("Black", null, 2)], 2);
    await expect(db`update products set stock=1 where id=${id}::uuid`).rejects.toThrow("Adjust stock by variant");
    await expect(db`update products set color_variants_enabled=false where id=${id}::uuid`).rejects.toThrow("reconciled variant");
    const [v] = await db`select id from product_variants where product_id=${id}::uuid`;
    await expect(db`update product_variants set stock=-1 where id=${v?.["id"]}::uuid`).rejects.toThrow();
    await expect(db.begin(async sql => { await sql`select set_config('request.jwt.claim.sub',${adminId},true)`; await sql`select adjust_product_inventory(${id}::uuid,${v?.["id"]}::uuid,1,1)`; })).rejects.toThrow("Stock changed");
    expect(await stock(id)).toBe(2);
  });
  it("enforces null-aware case-insensitive uniqueness", async () => {
    const id = await product(2);
    await expect(db.begin(async sql => {
      await sql`select set_config('jav.variant_config',${id},true)`;
      await sql`insert into product_variants(product_id,color_name,stock) values(${id}::uuid,'Black',1)`;
      await sql`insert into product_variants(product_id,color_name,stock) values(${id}::uuid,'black',1)`;
    })).rejects.toThrow("variants_normalized_combination");
    expect(await stock(id)).toBe(2);
  });
  it("rejects direct combination creation/activation and protects snapshots", async () => {
    const id = await product(2);
    await expect(db`insert into product_variants(product_id,color_name,stock) values(${id}::uuid,'Black',1)`).rejects.toThrow("reconciled variant configuration");
    await configure(id, true, false, [combination("Black", null, 2)], 2);
    const [v] = await db`select id from product_variants where product_id=${id}::uuid`;
    await expect(db`update product_variants set active=false where id=${v?.["id"]}::uuid`).rejects.toThrow("reconciled variant configuration");
    const r = await order(input([{ id, variant_id: String(v?.["id"]), quantity: 1 }]));
    await expect(db`update order_items set color_snapshot='White' where order_id=${r.order.id}::uuid`).rejects.toThrow("immutable");
  });
  it("includes immutable selections in status notification messages", async () => {
    const id = await product(2); await configure(id, true, true, [combination("Black", "128 GB", 2)], 2);
    const [v] = await db`select id from product_variants where product_id=${id}::uuid`;
    const r = await order(input([{ id, variant_id: String(v?.["id"]), quantity: 1 }]));
    const [notice] = await db`insert into notifications(order_id,message) values(${r.order.id}::uuid,'Order preparing.') returning message`;
    expect(notice?.["message"]).toContain("Black / 128 GB");
  });
  it("restricts public reads and denies public/admin-unauthorized writes", async () => {
    const id = await product(1); await configure(id, true, false, [combination("Blue", null, 1)], 1);
    const publicRows = await db.begin(async sql => { await sql.unsafe("set local role anon"); return sql`select id from product_variants where product_id=${id}::uuid`; });
    expect(publicRows).toHaveLength(1);
    await db`update products set active=false where id=${id}::uuid`;
    const hidden = await db.begin(async sql => { await sql.unsafe("set local role anon"); return sql`select id from product_variants where product_id=${id}::uuid`; }); expect(hidden).toHaveLength(0);
    await expect(db.begin(async sql => { await sql.unsafe("set local role anon"); await sql`select create_order_atomic(${sql.json(input([{ id, quantity: 1 }]))})`; })).rejects.toThrow("permission denied");
    await expect(db.begin(async sql => { await sql.unsafe("set local role authenticated"); await sql`select configure_product_variants(${id}::uuid,false,false,'[]'::jsonb,1)`; })).rejects.toThrow("Forbidden");
  });
  it("configure_initial_product_variants atomically rejects preexisting variants/flags, inactive products, images, and non-admins", async () => {
    const configureInitial = (id: string, color: boolean, storage: boolean, variants: { color_name: string | null; color_hex: string | null; storage: string | null; stock: number; image: string | null; active: boolean }[], expected: number) =>
      db.begin(async sql => {
        await sql`select set_config('request.jwt.claim.sub',${adminId},true)`;
        await sql`select configure_initial_product_variants(${id}::uuid,${color},${storage},${sql.json(variants)},${expected})`;
      });

    const cleanId = await product(2);
    await expect(configureInitial(cleanId, true, false, [{ color_name: "Pink", color_hex: "#E6A5BF", storage: null, stock: 2, image: "https://example.com/p.jpg", active: true }], 2)).rejects.toThrow("images are not allowed");
    await expect(db.begin(async sql => { await sql.unsafe("set local role authenticated"); await sql`select configure_initial_product_variants(${cleanId}::uuid,true,false,${sql.json([combination("Pink", null, 2)])},2)`; })).rejects.toThrow("Forbidden");

    await configureInitial(cleanId, true, true, [{ color_name: "Pink", color_hex: "#E6A5BF", storage: "128 GB", stock: 2, image: null, active: true }], 2);
    expect(await stock(cleanId)).toBe(2);

    // Rejects a second initial-variant call on the same product
    await expect(configureInitial(cleanId, true, true, [{ color_name: "Pink", color_hex: "#E6A5BF", storage: "128 GB", stock: 2, image: null, active: true }], 2)).rejects.toThrow("already has existing variants");

    // Even after disabling variants, historical inactive variant rows still block initial bulk configuration
    await configure(cleanId, false, false, [], 2);
    await expect(configureInitial(cleanId, true, false, [{ color_name: "Black", color_hex: "#171717", storage: null, stock: 2, image: null, active: true }], 2)).rejects.toThrow("already has existing variants");

    // Rejects inactive product and stock mismatch
    const inactiveId = await product(1);
    await db`update products set active=false where id=${inactiveId}::uuid`;
    await expect(configureInitial(inactiveId, true, false, [combination("Blue", null, 1)], 1)).rejects.toThrow("inactive");

    const mismatchId = await product(3);
    await expect(configureInitial(mismatchId, true, false, [combination("Blue", null, 1)], 1)).rejects.toThrow("Stock changed");
  });
  it("supports nullable variant price overrides, bulk storage pricing, stale/auth guards, legacy configure preservation, and authoritative order totals", async () => {
    const updatePrices = (id: string, expectedBase: number, updates: { variant_id: string; expected_price_override: number | null; price_override: number | null }[]) =>
      db.begin(async sql => {
        await sql`select set_config('request.jwt.claim.sub',${adminId},true)`;
        await sql`select update_product_variant_prices(${id}::uuid,${expectedBase},${sql.json(updates)})`;
      });

    const id = await product(6); // base price = 25.00
    await configure(id, true, true, [
      combination("Black", "128 GB", 2),
      combination("White", "256 GB", 2),
      combination("Blue", "256 GB", 2),
    ], 6);

    const rows = await db`select id, color_name, storage, price_override from product_variants where product_id=${id}::uuid order by color_name`;
    const black128 = String(rows.find(r => r["color_name"] === "Black")?.["id"]);
    const blue256 = String(rows.find(r => r["color_name"] === "Blue")?.["id"]);
    const white256 = String(rows.find(r => r["color_name"] === "White")?.["id"]);
    expect(rows.every(r => r["price_override"] === null)).toBe(true);

    // Bulk set price for all colors of 256 GB to 39.95 (exact cents)
    await updatePrices(id, 25, [
      { variant_id: blue256, expected_price_override: null, price_override: 39.95 },
      { variant_id: white256, expected_price_override: null, price_override: 39.95 },
    ]);

    // Unauthorized caller rejected
    await expect(db.begin(async sql => {
      await sql.unsafe("set local role authenticated");
      await sql`select update_product_variant_prices(${id}::uuid,25,${sql.json([{ variant_id: black128, expected_price_override: null, price_override: 30 }])})`;
    })).rejects.toThrow("Forbidden");

    // Stale expected_base_price and stale expected_price_override rejected atomically
    await expect(updatePrices(id, 20, [{ variant_id: black128, expected_price_override: null, price_override: 30 }])).rejects.toThrow("base price changed");
    await expect(updatePrices(id, 25, [{ variant_id: blue256, expected_price_override: null, price_override: 45 }])).rejects.toThrow("Variant price changed");

    // Invalid precision (>2 decimals) and negative price rejected
    await expect(updatePrices(id, 25, [{ variant_id: black128, expected_price_override: null, price_override: 29.999 }])).rejects.toThrow("at most 2 decimal");
    await expect(updatePrices(id, 25, [{ variant_id: black128, expected_price_override: null, price_override: -1 }])).rejects.toThrow("at most 2 decimal");

    // Legacy configure_product_variants without price_override preserves existing overrides
    await configure(id, true, true, [
      combination("Black", "128 GB", 2),
      combination("White", "256 GB", 2),
      combination("Blue", "256 GB", 2),
    ], 6);
    const afterLegacy = await db`select id, price_override from product_variants where product_id=${id}::uuid`;
    expect(Number(afterLegacy.find(r => String(r["id"]) === blue256)?.["price_override"])).toBe(39.95);
    expect(afterLegacy.find(r => String(r["id"]) === black128)?.["price_override"]).toBeNull();

    // Initial bulk variant RPC rejects price_override
    const freshId = await product(1);
    await expect(db.begin(async sql => {
      await sql`select set_config('request.jwt.claim.sub',${adminId},true)`;
      await sql`select configure_initial_product_variants(${freshId}::uuid,true,false,${sql.json([{ color_name: "Black", color_hex: null, storage: null, stock: 1, image: null, active: true, price_override: 30 }])},1)`;
    })).rejects.toThrow("prices are not allowed");

    // Authoritative order total uses variant override (39.95) + base fallback (25.00) = 64.95
    // Stale expected_total (50.00) is rejected before stock deduction
    await expect(order({ ...input([{ id, variant_id: black128, quantity: 1 }, { id, variant_id: blue256, quantity: 1 }]), expected_total: 50 } as never)).rejects.toThrow("Prices have changed");
    expect(await stock(id)).toBe(6);

    // Matching expected_total succeeds and persists exact unit prices on order_items
    const ord = await order({ ...input([{ id, variant_id: black128, quantity: 1 }, { id, variant_id: blue256, quantity: 1 }]), expected_total: 64.95 } as never);
    expect(Number(ord.order.total)).toBe(64.95);
    expect(Number(ord.items.find(i => i.color_snapshot === "Black")?.price)).toBe(25);
    expect(Number(ord.items.find(i => i.color_snapshot === "Blue")?.price)).toBe(39.95);
    expect(await stock(id)).toBe(4);
  });

  it("safely archives products with variants, orders, inventory history, or promotions, deletes unlinked products, and restores to inactive draft", async () => {
    const archiveAs = async (uid: string | null, id: string) => db.begin(async sql => {
      if (uid) await sql`select set_config('request.jwt.claim.sub',${uid},true)`;
      const [r] = await sql`select archive_or_delete_product(${id}::uuid) as result`;
      return r?.["result"] as { action: string; archived_at?: string; reasons?: string[] };
    });
    const restoreAs = async (uid: string | null, id: string) => db.begin(async sql => {
      if (uid) await sql`select set_config('request.jwt.claim.sub',${uid},true)`;
      const [r] = await sql`select restore_archived_product(${id}::uuid) as result`;
      return r?.["result"] as { action: string; active: boolean };
    });

    // 1. Unlinked product with no history or variants is hard-deleted cleanly
    const unlinkedId = await product(0);
    const delRes = await archiveAs(adminId, unlinkedId);
    expect(delRes.action).toBe("deleted");
    expect(await db`select id from products where id=${unlinkedId}::uuid`).toHaveLength(0);

    // 2. Unauthorized callers are rejected
    const nonAdmin = crypto.randomUUID();
    const protectedId = await product(2);
    await expect(archiveAs(nonAdmin, protectedId)).rejects.toThrow("Forbidden");
    await expect(restoreAs(nonAdmin, protectedId)).rejects.toThrow("Forbidden");

    // 3. Product with configured variants is archived (not deleted), retaining variants, stock, pricing, and blocking checkout/edits
    const varId = await product(3);
    await configure(varId, true, false, [combination("Black", null, 2), combination("White", null, 1)], 3);
    const varRes = await archiveAs(adminId, varId);
    expect(varRes.action).toBe("archived");
    expect(varRes.reasons).toContain("variants");
    const [archRow] = await db`select active, archived_at, stock from products where id=${varId}::uuid`;
    expect(archRow?.["active"]).toBe(false);
    expect(archRow?.["archived_at"]).not.toBeNull();
    expect(Number(archRow?.["stock"])).toBe(3);
    expect(await db`select id from product_variants where product_id=${varId}::uuid`).toHaveLength(2);

    // Archived product cannot be purchased, reactivated directly, or adjusted
    const [vBlack] = await db`select id from product_variants where product_id=${varId}::uuid and color_name='Black'`;
    await expect(order(input([{ id: varId, variant_id: String(vBlack?.["id"]), quantity: 1 }]))).rejects.toThrow("no longer available");
    await expect(db`update products set active=true where id=${varId}::uuid`).rejects.toThrow("Product is archived");
    await expect(db.begin(async sql => {
      await sql`select set_config('request.jwt.claim.sub',${adminId},true)`;
      await sql`select adjust_product_inventory(${varId}::uuid,${String(vBlack?.["id"])}::uuid,1,2)`;
    })).rejects.toThrow("Product is archived");

    // Public RLS hides archived product and its variants
    const pubVisible = await db.begin(async sql => {
      await sql`set local role anon`;
      return sql`select id from products where id=${varId}::uuid`;
    });
    expect(pubVisible).toHaveLength(0);

    // 4. Restore brings product back as inactive draft with stock/variants intact
    const restRes = await restoreAs(adminId, varId);
    expect(restRes.action).toBe("restored");
    expect(restRes.active).toBe(false);
    const [restoredRow] = await db`select active, archived_at, stock from products where id=${varId}::uuid`;
    expect(restoredRow?.["active"]).toBe(false);
    expect(restoredRow?.["archived_at"]).toBeNull();
    expect(Number(restoredRow?.["stock"])).toBe(3);

    // 5. Product with order reference is archived, retaining order_items
    const ordProdId = await product(2);
    await order(input([{ id: ordProdId, quantity: 1 }]));
    const ordArch = await archiveAs(adminId, ordProdId);
    expect(ordArch.action).toBe("archived");
    expect(ordArch.reasons).toContain("orders");
    expect(await db`select id from order_items where product_id=${ordProdId}::uuid`).toHaveLength(1);

    // 6. Product with inventory history only is archived, retaining inventory_movements
    const invProdId = await product(5); // initial stock trigger logs 1 inventory_movements row
    const invArch = await archiveAs(adminId, invProdId);
    expect(invArch.action).toBe("archived");
    expect(invArch.reasons).toContain("inventory_history");
    expect(await db`select id from inventory_movements where product_id=${invProdId}::uuid`).toHaveLength(1);

    // 7. Product with promotion link only is archived, retaining promotion_products
    const promoProdId = await product(0);
    const [promo] = await db`insert into promotions(title) values('Sale') returning id`;
    await db`insert into promotion_products(promotion_id,product_id) values(${String(promo?.["id"])}::uuid,${promoProdId}::uuid)`;
    const promoArch = await archiveAs(adminId, promoProdId);
    expect(promoArch.action).toBe("archived");
    expect(promoArch.reasons).toEqual(["promotions"]);
    expect(await db`select product_id from promotion_products where product_id=${promoProdId}::uuid`).toHaveLength(1);
  });

  describe("international product quotes (isolated fixtures)", () => {
    const fingerprint = "a".repeat(64);
    const quoteInput = (productId: string, key = crypto.randomUUID(), email = "quote@example.invalid", variantId: string | null = null) => ({
      checkout_key: key, customer_name: "Quote Fixture", email, phone: "5551234567", recipient_name: "Recipient Fixture", recipient_phone: "5557654321",
      destination_country: "CA", region: "Ontario", city: "Toronto", postal_code: "M5V 2T6", street_address: "123 Example Street", address_line2: "", notes: "",
      items: [{ id: productId, variant_id: variantId, quantity: 1 }],
    });
    const reviewInput = {
      transport_cost: 20, duties_taxes: 5, brokerage_insurance: 3, duties_payer: "DDP", payment_country: "CA",
      quote_expires_at: new Date(Date.now() + 7 * 86400000).toISOString(), admin_notes: "Verified fixture",
      review_checklist: { sanctions_export: true, carrier_restrictions: true, restricted_goods: true, destination_review: true },
    };
    async function submitQuote(data: ReturnType<typeof quoteInput>, print = fingerprint) {
      const [row] = await db`select submit_international_quote(${db.json(data)},${print}) as result`;
      return row?.["result"] as { id: string; reference: string; reused: boolean; merchandise_subtotal: number };
    }
    async function previewQuote(id: string, uid: string | null = adminId) {
      return db.begin(async sql => {
        if (uid) await sql`select set_config('request.jwt.claim.sub',${uid},true)`;
        const [row] = await sql`select preview_international_quote(${id}::uuid) as result`;
        return row?.["result"] as { available: boolean; merchandise_subtotal: number; merchandise_service_total: number };
      });
    }
    async function reviewQuote(id: string, finalize: boolean, input: object = reviewInput, expected = 100) {
      return db.begin(async sql => {
        await sql`select set_config('request.jwt.claim.sub',${adminId},true)`;
        await sql`select save_delivery_quote_details(${id}::uuid,${sql.json({ measured_package:{weight:2,weight_unit:'lb',length:10,width:8,height:5,dimension_unit:'in',billable_weight:3},carrier:'Fixture carrier',carrier_service:'Ground',tracking_number:'',insurance_cost:0,sales_tax:0,complete_price_reviewed:true })})`;
        const [row] = await sql`select review_international_quote(${id}::uuid,${sql.json(JSON.parse(JSON.stringify(input)))},${finalize},${expected}) as result`;
        return row?.["result"] as { quote: { status: string; final_total: number; merchandise_service_total: number } };
      });
    }

    it("requires an allowed country, validates authoritative snapshots, reserves no stock, and is idempotent", async () => {
      const id = await product(5);
      await db`update products set price=100 where id=${id}::uuid`;
      const data = quoteInput(id);
      await expect(submitQuote(data)).rejects.toThrow("not currently enabled");
      await db`update international_quote_settings set allowed_countries=array['CA'] where id=true`;
      const beforeOrders = await db`select count(*) as n from orders`;
      const created = await submitQuote(data);
      expect(created.reused).toBe(false);
      expect(Number(created.merchandise_subtotal)).toBe(100);
      expect(await stock(id)).toBe(5);
      expect(Number(beforeOrders[0]?.["n"])).toBe(Number((await db`select count(*) as n from orders`)[0]?.["n"]));
      expect((await submitQuote(data)).reused).toBe(true);
      await expect(submitQuote(data, "b".repeat(64))).rejects.toThrow("different details");
      const [item] = await db`select name,quantity,unit_price,stock_at_request from international_shipping_quote_items where quote_id=${created.id}::uuid`;
      expect(item).toMatchObject({ name: "Local fixture", quantity: 1, stock_at_request: 5 });
      expect(Number(item?.["unit_price"])).toBe(100);
      expect((await previewQuote(created.id)).available).toBe(true);
      const concurrentData = quoteInput(id, crypto.randomUUID(), "concurrent-quote@example.invalid");
      const concurrent = await Promise.all([submitQuote(concurrentData), submitQuote(concurrentData)]);
      expect(concurrent[0]?.id).toBe(concurrent[1]?.id);
      expect(concurrent.filter((result) => result.reused)).toHaveLength(1);
      expect(await db`select id from international_shipping_quotes where checkout_key=${concurrentData.checkout_key}::uuid`).toHaveLength(1);
    });

    it("finalizes exact DDP and DAP totals only after review, then locks the quote", async () => {
      const id = await product(5);
      await db`update products set price=100 where id=${id}::uuid`;
      await db`update international_quote_settings set allowed_countries=array['CA'] where id=true`;
      const ddp = await submitQuote(quoteInput(id));
      await expect(reviewQuote(ddp.id, true, { ...reviewInput, review_checklist: { sanctions_export: true, carrier_restrictions: false, restricted_goods: true, destination_review: true } })).rejects.toThrow("Complete all");
      const finalized = await reviewQuote(ddp.id, true);
      expect(finalized.quote.status).toBe("quoted");
      expect(Number(finalized.quote.merchandise_service_total)).toBe(120);
      expect(Number(finalized.quote.final_total)).toBe(156.29);
      expect(await stock(id)).toBe(5);
      await expect(reviewQuote(ddp.id, false)).rejects.toThrow("Only draft");
      const dap = await submitQuote(quoteInput(id));
      const dapResult = await reviewQuote(dap.id, true, { ...reviewInput, duties_payer: "DAP", duties_taxes: 99 });
      expect(Number(dapResult.quote.final_total)).toBe(151.03);
    });

    it("rejects stale prices, expired quotes, archived products, and invalid variants", async () => {
      const id = await product(3);
      await db`update products set price=100 where id=${id}::uuid`;
      await db`update international_quote_settings set allowed_countries=array['CA'] where id=true`;
      const stale = await submitQuote(quoteInput(id));
      await expect(reviewQuote(stale.id, true, reviewInput, 99)).rejects.toThrow("prices changed");
      await expect(reviewQuote(stale.id, true, { ...reviewInput, quote_expires_at: new Date(Date.now() - 1000).toISOString() })).rejects.toThrow("Quote expiry");
      await configure(id, true, false, [combination("Black", null, 3)], 3);
      const [variant] = await db`select id from product_variants where product_id=${id}::uuid`;
      const withVariant = await submitQuote(quoteInput(id, crypto.randomUUID(), "variant-quote@example.invalid", String(variant?.["id"])));
      await db.begin(async sql => {
        await sql`select set_config('request.jwt.claim.sub',${adminId},true)`;
        await sql`select archive_or_delete_product(${id}::uuid)`;
      });
      expect((await previewQuote(withVariant.id)).available).toBe(false);
      await expect(reviewQuote(withVariant.id, true)).rejects.toThrow("unavailable or has insufficient stock");
      expect(await stock(id)).toBe(3);
    });

    it("enforces RLS, admin-only review, and the durable per-email request limit", async () => {
      const id = await product(20);
      await db`update international_quote_settings set allowed_countries=array['CA'] where id=true`;
      const created = await submitQuote(quoteInput(id, crypto.randomUUID(), "rls@example.invalid"));
      await expect(db.begin(async sql => { await sql.unsafe("set local role anon"); return sql`select id from international_shipping_quotes`; })).rejects.toThrow("permission denied");
      await expect(previewQuote(created.id, crypto.randomUUID())).rejects.toThrow("Forbidden");
      await expect(db.begin(async sql => { await sql.unsafe("set local role anon"); await sql`select submit_international_quote(${sql.json(quoteInput(id))},${fingerprint})`; })).rejects.toThrow("permission denied");
      for (let index = 0; index < 5; index += 1) await submitQuote(quoteInput(id, crypto.randomUUID(), "limited@example.invalid"));
      await expect(submitQuote(quoteInput(id, crypto.randomUUID(), "limited@example.invalid"))).rejects.toThrow("Too many quote requests");
      expect(await stock(id)).toBe(20);
    });

    it("creates domestic quotes with zero markup and no stock reservation or country auto-enablement", async()=>{
      const id=await product(8); await db`update products set price=100 where id=${id}::uuid`;
      await db`update international_quote_settings set allowed_countries='{}',domestic_common_pricing_enabled=false where id=true`;
      const q=await submitQuote({...quoteInput(id,crypto.randomUUID(),"domestic@example.invalid"),quote_scope:"domestic",destination_country:"US"} as ReturnType<typeof quoteInput>);
      const [row]=await db`select quote_scope,margin_percent from international_shipping_quotes where id=${q.id}::uuid`;
      expect(row?.["quote_scope"]).toBe("domestic"); expect(Number(row?.["margin_percent"])).toBe(0); expect(await stock(id)).toBe(8);
      expect(Number((await previewQuote(q.id)).merchandise_service_total)).toBe(100);
      const done=await reviewQuote(q.id,true,{...reviewInput,duties_payer:"DDP",duties_taxes:0},100);
      expect(Number(done.quote.final_total)).toBe(123);
      await expect(submitQuote({...quoteInput(id),quote_scope:"domestic"} as ReturnType<typeof quoteInput>)).rejects.toThrow("not currently enabled");
      await expect(order({...input([{id,quantity:1}]),delivery_method:"shipping",destination_country:"US",address:"123 Example Street"} as never)).rejects.toThrow("Delivery requires an approved quote");
    });
    it("ignores the legacy common-pricing setting for every new domestic order and preserves original snapshots",async()=>{
      const id=await product(10); await db`update products set price=100 where id=${id}::uuid`;
      const old=await order(input([{id,quantity:1}])); expect(Number(old.order.total)).toBe(100);
      await db`update international_quote_settings set domestic_common_pricing_enabled=true where id=true`;
      const newOrder=await order(input([{id,quantity:1}])); expect(Number(newOrder.order.total)).toBe(100);
      const paypal=await order({...input([{id,quantity:1}]),payment_method:"paypal"} as never);expect(Number(paypal.order.total)).toBe(100);
      const zelle=await order({...input([{id,quantity:1}]),payment_method:"zelle",payment_reference:"fixture-reference-only"} as never);expect(Number(zelle.order.total)).toBe(100);
      await configure(id,true,false,[{...combination("Black",null,6),price_override:630}],6);
      const [variant]=await db`select id from product_variants where product_id=${id}::uuid`;
      const variantOrder=await order(input([{id,variant_id:String(variant?.["id"]),quantity:1}])); expect(Number(variantOrder.order.total)).toBe(630);
      const [productRow]=await db`select price from products where id=${id}::uuid`; expect(Number(productRow?.["price"])).toBe(100);
      const [oldRow]=await db`select total from orders where id=${old.order.id}::uuid`; expect(Number(oldRow?.["total"])).toBe(100);
      const [publicPricing]=await db`select public_commercial_pricing() as value`; expect(publicPricing?.["value"]).toMatchObject({enabled:false});
      await db`update international_quote_settings set domestic_common_pricing_enabled=false where id=true`;
    });
    it("verifies provider amount/currency once without re-deducting stock and denies client proof forgery",async()=>{
      const id=await product(3); const created=await order(input([{id,quantity:1}]));
      await expect(db`select verify_provider_order_payment(${created.order.id}::uuid,'card','pi_fixture',2499,'USD')`).rejects.toThrow("mismatch");
      await expect(db`select verify_provider_order_payment(${created.order.id}::uuid,'card','pi_fixture',2500,'EUR')`).rejects.toThrow("mismatch");
      await expect(db.begin(async sql=>{await sql`set local role authenticated`;return sql`select verify_provider_order_payment(${created.order.id}::uuid,'card','pi_fixture',2500,'USD')`;})).rejects.toThrow("permission denied");
      await db`select verify_provider_order_payment(${created.order.id}::uuid,'card','pi_fixture',2500,'USD',1.03)`;
      await db`select verify_provider_order_payment(${created.order.id}::uuid,'card','pi_fixture',2500,'USD',1.03)`;
      expect(await stock(id)).toBe(2);
      const [row]=await db`select provider_payment_verified,payment_status,provider_actual_fee from orders where id=${created.order.id}::uuid`;
      expect(row?.["provider_payment_verified"]).toBe(true);expect(row?.["payment_status"]).toBe("confirmed");expect(Number(row?.["provider_actual_fee"])).toBe(1.03);
    });

    it("sets the markup default to 20 and only replaces the current 10 setting, leaving finalized quotes unchanged",async()=>{
      const [cfg]=await db`select margin_percent from international_quote_settings where id=true`;expect(Number(cfg?.["margin_percent"])).toBe(20);
      const [defaultRow]=await db`select column_default from information_schema.columns where table_schema='public' and table_name='international_quote_settings' and column_name='margin_percent'`;expect(defaultRow?.["column_default"]).toBe('20');
      const prefix=(await readFile("drizzle/migrations/0018_delivery_quote_scope_and_common_pricing.sql","utf8")).split("ALTER TABLE public.international_quote_settings ADD COLUMN")[0];
      if(!prefix) throw new Error("Missing migration prefix");
      const before=await db`select id,final_total,margin_percent from international_shipping_quotes where status='quoted' order by id`;
      await db`update international_quote_settings set margin_percent=35 where id=true`;await db.unsafe(prefix);
      expect(Number((await db`select margin_percent from international_quote_settings where id=true`)[0]?.["margin_percent"])).toBe(35);
      await db`update international_quote_settings set margin_percent=10 where id=true`;await db.unsafe(prefix);
      expect(Number((await db`select margin_percent from international_quote_settings where id=true`)[0]?.["margin_percent"])).toBe(20);
      const after=await db`select id,final_total,margin_percent from international_shipping_quotes where status='quoted' order by id`;expect(after).toEqual(before);
    });
    it("blocks forged provider proof on authenticated writes and missing delivery review details",async()=>{
      const id=await product(3);const o=await order(input([{id,quantity:1}]));
      await expect(db.begin(async sql=>{await sql`grant select,update on orders to authenticated`;await sql`set local role authenticated`;await sql`update orders set provider_payment_verified=true where id=${o.order.id}::uuid`;})).rejects.toThrow("server-only");
      await expect(db.begin(async sql=>{await sql`grant insert on orders to authenticated`;await sql`set local role authenticated`;await sql`insert into orders(order_number,customer_name,email,phone,provider_payment_verified) values('FORGED-TEST','Fixture','fixture@example.invalid','5551234567',true)`;})).rejects.toThrow("server-only");
      await db`update international_quote_settings set allowed_countries=array['CA'] where id=true`;
      const q=await submitQuote(quoteInput(id,crypto.randomUUID(),"missing-review@example.invalid"));
      await expect(db.begin(async sql=>{await sql`select set_config('request.jwt.claim.sub',${adminId},true)`;await sql`select review_international_quote(${q.id}::uuid,${sql.json(reviewInput)},true,25)`;})).rejects.toThrow("complete customer price");
      await expect(db.begin(async sql=>{await sql`select set_config('request.jwt.claim.sub',${crypto.randomUUID()},true)`;await sql`select save_delivery_quote_details(${q.id}::uuid,'{}'::jsonb)`;})).rejects.toThrow("Forbidden");
    });
  });
});