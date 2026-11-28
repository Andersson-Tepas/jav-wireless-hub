import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/products/$id")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async (c) => (await import("@/lib/api-handlers.server")).getProduct(c as never),
    },
  },
});
