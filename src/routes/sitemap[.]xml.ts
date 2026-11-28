import { createFileRoute } from "@tanstack/react-router";
import { getRouterInstance } from "@tanstack/react-start";
import {
  isSitemapRouteIncluded,
  sitemapPathForLocation,
  sitemapStaticPaths,
  sitemapXML,
  type SitemapEntry,
} from "@/lib/sitemap";

const BASE_URL = "https://javwireless.app";
const SERVICE_ROUTE_ID = "/servicios/$slug";

export type ServiceSlugBatchFetcher = (
  from: number,
  to: number,
) => Promise<{ data: Array<{ slug: string }> | null; error: unknown }>;

export async function fetchAllActiveServiceSlugs(
  fetchBatch: ServiceSlugBatchFetcher,
  pageSize = 1000,
): Promise<string[]> {
  const slugs: string[] = [];
  for (let offset = 0; ; ) {
    const { data, error } = await fetchBatch(offset, offset + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    for (const row of data) slugs.push(row.slug);
    if (data.length < pageSize) break;
    offset += data.length;
  }
  return slugs;
}

export const Route = createFileRoute("/sitemap.xml")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async () => {
        if (!BASE_URL) {
          return new Response("Sitemap domain not configured", {
            status: 503,
            headers: { "Cache-Control": "no-store" },
          });
        }
        const router = await getRouterInstance();
        const entries: SitemapEntry[] = sitemapStaticPaths(router).map((path) => ({ path }));

        if (isSitemapRouteIncluded(router.routesById[SERVICE_ROUTE_ID])) {
          const { createClient } = await import("@supabase/supabase-js");
          const url = process.env["SUPABASE_URL"];
          const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
          if (!url || !key) {
            return new Response("Sitemap data source not configured", {
              status: 503,
              headers: { "Cache-Control": "no-store" },
            });
          }
          const supabase = createClient(url, key, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: {
              fetch: (input, init) => {
                const headers = new Headers(init?.headers);
                // Opaque sb_ keys are not JWTs; send apikey without the default bearer.
                if (key.startsWith("sb_") && headers.get("Authorization") === "Bearer " + key) {
                  headers.delete("Authorization");
                }
                headers.set("apikey", key);
                return fetch(input, { ...init, headers });
              },
            },
          });

          const slugs = await fetchAllActiveServiceSlugs(async (from, to) =>
            supabase.from("services").select("slug").eq("active", true).order("slug").range(from, to),
          );
          for (const slug of slugs) {
            const location = router.buildLocation({
              to: "/servicios/$slug",
              params: { slug },
              search: () => ({}),
              hash: "",
            });
            const path = sitemapPathForLocation(router, location, SERVICE_ROUTE_ID);
            if (path) entries.push({ path });
          }
        }

        if (entries.length === 0) {
          return new Response(
            'No pages are included in this sitemap. Check route decisions and ancestor exclusions. Setting "exclude-subtree" on the root excludes the entire site.',
            { status: 404, headers: { "Cache-Control": "no-store" } },
          );
        }
        return new Response(sitemapXML(BASE_URL, entries), {
          headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=3600" },
        });
      },
    },
  },
});