import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/service-requests")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async (c) => (await import("@/lib/api-handlers.server")).postServiceRequest(c as never),
    },
  },
});
