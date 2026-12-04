// @vitest-environment node
import { readFile } from "node:fs/promises";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commonRetailPrice } from "@/lib/commercial-pricing";

const url = process.env["VARIANT_TEST_DATABASE_URL"];
if (url && !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("Common-pricing tests require an isolated localhost database");
const db = postgres(url ?? "postgres://postgres@127.0.0.1:55432/postgres", { max: 4 });
const adminId = "00000000-0000-4000-8000-000000000001";

type Line = { id: string; quantity: number; variant_id?: string };
const input = (items: Line[], key = crypto.randomUUID()) => ({ checkout_key: key, customer_name: "Fixture", email: "fixture@example.invalid", phone: "5551234567", delivery_method: "pickup", payment_method: "card", items });
async function product(price: number, stock = 20) {
  const [row] = await db`insert into public.products(name,stock,price) values('Common pricing fixture',${stock},${price}) returning id`;
  if (!row) throw new Error("Missing fixture");
  return String(row["id"]);
}
type OrderFixture = ReturnType<typeof input> & { expected_total?: number; payment_reference?: string };
async function order(data: OrderFixture) {
  const [row] = await db`select create_order_atomic(${db.json(JSON.parse(JSON.stringify(data)))}) as result`;
  return row?.["result"] as { order: { id: string; total: number }; items: { price: number; quantity: number }[]; reused: boolean };
}
async function stock(id: string) {
  const [row] = await db`select stock from products where id=${id}::uuid`;
  return Number(row?.["stock"]);
}

describe.skipIf(!url)("reviewed common-pricing activation (fresh local PostgreSQL only)", () => {
  beforeAll(async () => {
    await db.unsafe(await readFile("src/test/fixtures/variant-database.sql", "utf8"));
    for (const file of [
      "0006_opt_in_product_variants.sql", "0007_variant_inventory_write_guards.sql", "0008_variant_configuration_and_notification_guards.sql",
      "0009_guard_initial_variant_bulk_config.sql", "0010_variant_price_overrides.sql", "0011_product_archive_and_safe_delete.sql",
      "0012_international_product_quotes.sql", "0013_draft_international_quote_margin.sql", "0014_international_quote_lifecycle_guard.sql",
      "0015_fix_international_quote_product_lock.sql", "0016_restrict_international_quote_trigger_functions.sql", "0017_concurrent_international_quote_idempotency.sql",
      "0018_delivery_quote_scope_and_common_pricing.sql", "0019_delivery_review_and_verified_payment_guards.sql", "0020_protect_provider_proof_on_order_insert.sql",
      "0021_retire_domestic_common_pricing.sql",
    ]) await db.unsafe(await readFile(`drizzle/migrations/${file}`, "utf8"));
    await db`insert into user_roles(user_id,role) values(${adminId}::uuid,'admin')`;
    await db.unsafe("GRANT USAGE ON SCHEMA public,auth TO anon,authenticated,service_role; GRANT SELECT ON products TO anon,authenticated; ALTER TABLE products ENABLE ROW LEVEL SECURITY;");
  });
  afterAll(async () => { await db.end(); });

  it("preserves stored bases and historical orders while making every new method/provider total match", async () => {
    const id630 = await product(630);
    const historicalInput = { ...input([{ id: id630, quantity: 1 }]), expected_total: 630 };
    const historical = await order(historicalInput);
    expect(Number(historical.order.total)).toBe(630);

    await db.unsafe(await readFile("review/0022_common_commercial_pricing.sql", "utf8"));
    const [probe] = await db`select commercial_unit_price(630) as p630, commercial_unit_price(100) as p100`;
    expect(Number(probe?.["p630"])).toBe(653.29);
    expect(Number(probe?.["p100"])).toBe(104.13);
    for (const base of [0, 0.01, 25, 99.99, 100, 500, 630, 999.99]) {
      const [row] = await db`select commercial_unit_price(${base}) as price`;
      expect(Number(row?.["price"])).toBe(commonRetailPrice(base));
    }

    const cardInput = { ...input([{ id: id630, quantity: 1 }]), expected_total: 653.29 };
    const card = await order(cardInput);
    const cardRetry = await order(cardInput);
    expect(Number(card.order.total)).toBe(653.29);
    expect(Number(card.items[0]?.["price"])).toBe(653.29);
    expect(cardRetry.order.id).toBe(card.order.id);
    expect(cardRetry.reused).toBe(true);
    expect(await stock(id630)).toBe(18);

    const paypal = await order({ ...input([{ id: id630, quantity: 1 }]), payment_method: "paypal", expected_total: 653.29 });
    const zelle = await order({ ...input([{ id: id630, quantity: 1 }]), payment_method: "zelle", payment_reference: "local-fixture", expected_total: 653.29 });
    expect(Number(paypal.order.total)).toBe(653.29);
    expect(Number(zelle.order.total)).toBe(653.29);

    await expect(order({ ...input([{ id: id630, quantity: 1 }]), expected_total: 630 })).rejects.toThrow("Prices have changed");
    await expect(db`select verify_provider_order_payment(${card.order.id}::uuid,'card','pi_local_fixture',63000,'USD')`).rejects.toThrow("mismatch");
    await db`select verify_provider_order_payment(${card.order.id}::uuid,'card','pi_local_fixture',65329,'USD',23.29)`;

    const id100 = await product(100, 5);
    const multiple = await order({ ...input([{ id: id630, quantity: 2 }, { id: id100, quantity: 1 }]), expected_total: 1410.71 });
    expect(Number(multiple.order.total)).toBe(1410.71);

    const variantProduct = await product(500, 4);
    await db.begin(async sql => {
      await sql`select set_config('request.jwt.claim.sub',${adminId},true)`;
      await sql`select configure_product_variants(${variantProduct}::uuid,true,false,${sql.json([{ color_name: "Black", color_hex: null, storage: null, stock: 4, image: null, active: true, price_override: 630 }])},4)`;
    });
    const [variant] = await db`select id,price_override from product_variants where product_id=${variantProduct}::uuid`;
    const variantOrder = await order({ ...input([{ id: variantProduct, variant_id: String(variant?.["id"]), quantity: 1 }]), expected_total: 653.29 });
    expect(Number(variantOrder.order.total)).toBe(653.29);
    expect(Number(variant?.["price_override"])).toBe(630);

    const [stored630] = await db`select price from products where id=${id630}::uuid`;
    const [storedHistorical] = await db`select total from orders where id=${historical.order.id}::uuid`;
    expect(Number(stored630?.["price"])).toBe(630);
    expect(Number(storedHistorical?.["total"])).toBe(630);

    await db`update international_quote_settings set domestic_common_pricing_enabled=true where id=true`;
    expect(Number((await db`select commercial_unit_price(100) as price`)[0]?.["price"])).toBe(104.13);
    await db`update international_quote_settings set domestic_common_pricing_enabled=false where id=true`;
  });

  it("keeps international 20% quote math unchanged and applies common pricing only to domestic quotes", async () => {
    const id = await product(100, 10);
    await db`update international_quote_settings set allowed_countries=array['CA'] where id=true`;
    const baseQuote = {
      checkout_key: crypto.randomUUID(), customer_name: "Quote Fixture", email: "quote@example.invalid", phone: "5551234567",
      recipient_name: "Recipient Fixture", recipient_phone: "5557654321", destination_country: "CA", region: "Ontario", city: "Toronto",
      postal_code: "M5V 2T6", street_address: "123 Example Street", address_line2: "", notes: "", items: [{ id, variant_id: null, quantity: 1 }],
    };
    const submit = async (data: object) => (await db`select submit_international_quote(${db.json(JSON.parse(JSON.stringify(data)))},${"a".repeat(64)}) as result`)[0]?.["result"] as { id: string; merchandise_subtotal: number };
    const international = await submit(baseQuote);
    expect(Number(international.merchandise_subtotal)).toBe(100);

    const review = {
      transport_cost: 20, duties_taxes: 5, brokerage_insurance: 3, duties_payer: "DDP", payment_country: "CA",
      quote_expires_at: new Date(Date.now() + 7 * 86400000).toISOString(), admin_notes: "Verified fixture",
      review_checklist: { sanctions_export: true, carrier_restrictions: true, restricted_goods: true, destination_review: true },
    };
    const finalize = async (quoteId: string, expected: number, reviewInput: object = review) => db.begin(async sql => {
      await sql`select set_config('request.jwt.claim.sub',${adminId},true)`;
      await sql`select save_delivery_quote_details(${quoteId}::uuid,${sql.json({ measured_package: { weight: 2, weight_unit: "lb", length: 10, width: 8, height: 5, dimension_unit: "in", billable_weight: 3 }, carrier: "Fixture carrier", carrier_service: "Ground", tracking_number: "", insurance_cost: 0, sales_tax: 0, complete_price_reviewed: true })})`;
      const [row] = await sql`select review_international_quote(${quoteId}::uuid,${sql.json(JSON.parse(JSON.stringify(reviewInput)))},true,${expected}) as result`;
      return row?.["result"] as { quote: { merchandise_service_total: number; final_total: number } };
    });
    const finalizedInternational = await finalize(international.id, 100);
    expect(Number(finalizedInternational.quote.merchandise_service_total)).toBe(120);
    expect(Number(finalizedInternational.quote.final_total)).toBe(156.29);
    expect(await stock(id)).toBe(10);

    const domestic = await submit({ ...baseQuote, checkout_key: crypto.randomUUID(), quote_scope: "domestic", destination_country: "US", region: "NY", city: "Bay Shore", postal_code: "11706" });
    expect(Number(domestic.merchandise_subtotal)).toBe(104.13);
    const finalizedDomestic = await finalize(domestic.id, 104.13, { ...review, payment_country: "US", duties_taxes: 0 });
    expect(Number(finalizedDomestic.quote.merchandise_service_total)).toBe(104.13);
    expect(Number(finalizedDomestic.quote.final_total)).toBe(127.13);
  });
});
