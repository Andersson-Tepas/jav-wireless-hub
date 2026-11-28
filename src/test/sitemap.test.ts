import { describe, expect, it } from "vitest";
import { isSitemapRouteIncluded, sitemapXML } from "@/lib/sitemap";
import { fetchAllActiveServiceSlugs } from "@/routes/sitemap[.]xml";

describe("sitemapXML", () => {
  it("builds valid XML for javwireless.app and deduplicates URLs", () => {
    const xml = sitemapXML("https://javwireless.app", [
      { path: "/" },
      { path: "/productos" },
      { path: "/productos" },
      { path: "/servicios/envios-de-dinero" },
    ]);
    expect(xml).toContain("<loc>https://javwireless.app/</loc>");
    expect(xml).toContain("<loc>https://javwireless.app/productos</loc>");
    expect(xml).toContain("<loc>https://javwireless.app/servicios/envios-de-dinero</loc>");
    expect(xml.match(/\/productos<\/loc>/g)).toHaveLength(1);
  });

  it("rejects non-origin base URLs and unsafe paths", () => {
    expect(() => sitemapXML("https://javwireless.app/subpath", [{ path: "/" }])).toThrow();
    expect(() => sitemapXML("https://javwireless.app", [{ path: "//evil.example" }])).toThrow();
  });
});

describe("isSitemapRouteIncluded", () => {
  it("excludes routes under an exclude-subtree ancestor", () => {
    const parent = { isRoot: false, options: { staticData: { sitemap: "exclude-subtree" } } };
    const child = { isRoot: false, parentRoute: parent, options: { staticData: { sitemap: true } } };
    expect(isSitemapRouteIncluded(child as never)).toBe(false);
  });
});

describe("fetchAllActiveServiceSlugs", () => {
  it("paginates through multiple batches until completion", async () => {
    const batches = [
      [{ slug: "envios-de-dinero" }, { slug: "pago-de-bills" }],
      [{ slug: "recargas" }, { slug: "reparaciones" }],
      [{ slug: "vuelos" }],
    ];
    const calls: Array<[number, number]> = [];
    const slugs = await fetchAllActiveServiceSlugs(async (from, to) => {
      calls.push([from, to]);
      return { data: batches[calls.length - 1] ?? [], error: null };
    }, 2);

    expect(slugs).toEqual(["envios-de-dinero", "pago-de-bills", "recargas", "reparaciones", "vuelos"]);
    expect(calls).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
  });

  it("surfaces a later-batch error instead of returning partial results", async () => {
    let call = 0;
    await expect(
      fetchAllActiveServiceSlugs(async () => {
        call += 1;
        if (call === 1) return { data: [{ slug: "envios-de-dinero" }, { slug: "pago-de-bills" }], error: null };
        return { data: null, error: new Error("database timeout") };
      }, 2),
    ).rejects.toThrow("database timeout");
  });
});