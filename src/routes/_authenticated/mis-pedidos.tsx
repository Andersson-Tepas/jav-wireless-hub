import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMyOrders } from "@/lib/account.functions";
import { selectionLabel } from "@/lib/variants";
import { statusLabels, deliveryLabels } from "@/lib/site-data";

export const Route = createFileRoute("/_authenticated/mis-pedidos")({
  staticData: { sitemap: false },
  head: () => ({ meta: [{ title: "My Orders — JAV Wireless" }, { name: "description", content: "View your JAV Wireless orders." }, { property: "og:title", content: "My Orders — JAV Wireless" }, { property: "og:description", content: "Your order history." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  component: MyOrders,
});

function MyOrders() {
  const fetchOrders = useServerFn(getMyOrders);
  const { data, isLoading, error } = useQuery({ queryKey: ["my-orders"], queryFn: () => fetchOrders() });
  return (
    <section className="section-pad"><div className="container-page max-w-3xl">
      <p className="eyebrow">My account</p>
      <h1 className="mt-2 font-display text-3xl font-bold text-primary">My orders</h1>
      <p className="mt-2 text-sm text-muted-foreground">Orders placed using your account email.</p>
      <div className="mt-6 space-y-3">
        {isLoading && <p className="text-muted-foreground">Loading...</p>}
        {error && <p className="text-accent">We couldn’t load your orders.</p>}
        {data && data.length === 0 && <div className="card-soft p-6 text-muted-foreground">You don’t have any orders yet. <Link to="/productos" className="font-semibold text-primary">View products</Link></div>}
        {data?.map((o) => (
          <div key={o.order_number} className="card-soft flex flex-wrap items-center justify-between gap-3 p-5">
            <div><p className="font-bold text-primary">{o.order_number}</p><p className="text-xs text-muted-foreground">{new Date(o.created_at).toLocaleDateString("en-US")} · {(deliveryLabels as Record<string, string>)[o.delivery_method] ?? o.delivery_method}</p><ul className="mt-2 text-sm text-muted-foreground">{o.order_items.map((i, k) => <li key={k}>{i.quantity} × {i.name}{selectionLabel(i) ? ` — ${selectionLabel(i)}` : ""}</li>)}</ul></div>
            <span className="chip">{(statusLabels as Record<string, string>)[o.status] ?? o.status}</span>
            <p className="font-bold">${Number(o.total).toFixed(2)}</p>
          </div>
        ))}
      </div>
    </div></section>
  );
}
