import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/orders")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async (c) => (await import("@/lib/api-handlers.server")).postOrder(c as never),
    },
  },
});
