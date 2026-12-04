import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/carrito")({
  staticData: { sitemap: false },
  beforeLoad: () => {
    throw redirect({ to: "/checkout", replace: true });
  },
  head: () => ({ meta: [{ title: "Shopping Cart — JAV Wireless" }, { name: "description", content: "Review the items in your cart and proceed to checkout." }, { property: "og:title", content: "Cart — JAV Wireless" }, { property: "og:description", content: "Your JAV Wireless shopping cart." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: CartPage,
});

function CartPage() {
  return <Navigate to="/checkout" replace />;
}
