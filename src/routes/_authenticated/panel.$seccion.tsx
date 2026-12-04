import { createFileRoute, notFound } from "@tanstack/react-router";
import { Categories, Promotions, Requests, ServicesAdmin, Settings } from "@/components/admin/admin-misc";
import { Customers, Orders, Payments, Tracking } from "@/components/admin/admin-orders";
import { Inventory, Products } from "@/components/admin/admin-products";
import { InternationalQuotes } from "@/components/admin/international-quotes";

const sections: Record<string, { title: string; C: () => React.ReactNode }> = {
  productos: { title: "Products", C: Products },
  categorias: { title: "Categories", C: Categories },
  inventario: { title: "Inventory", C: Inventory },
  pedidos: { title: "Orders", C: Orders },
  cotizaciones: { title: "Delivery Quotes", C: InternationalQuotes },
  clientes: { title: "Customers", C: Customers },
  servicios: { title: "Services", C: ServicesAdmin },
  solicitudes: { title: "Service requests", C: Requests },
  pagos: { title: "Payments", C: Payments },
  promociones: { title: "Promotions", C: Promotions },
  seguimiento: { title: "Tracking and notifications", C: Tracking },
  configuracion: { title: "Settings", C: Settings },
};
// English aliases so /panel/products and /panel/requests also work.
if (sections["productos"]) sections["products"] = sections["productos"];
if (sections["solicitudes"]) sections["requests"] = sections["solicitudes"];
if (sections["cotizaciones"]) { sections["international-quotes"] = sections["cotizaciones"]; sections["delivery-quotes"] = sections["cotizaciones"]; }

export const Route = createFileRoute("/_authenticated/panel/$seccion")({
  staticData: { sitemap: false },
  beforeLoad: ({ params }) => { if (!sections[params.seccion]) throw notFound(); },
  head: ({ params }) => ({ meta: [{ title: `${sections[params.seccion]?.title ?? "Panel"} — JAV Wireless Admin` }, { name: "description", content: `Manage ${sections[params.seccion]?.title.toLowerCase() ?? "your store"} at JAV Wireless.` }, { property: "og:title", content: `${sections[params.seccion]?.title ?? "Panel"} — JAV Wireless Admin` }, { property: "og:description", content: `JAV Wireless ${sections[params.seccion]?.title.toLowerCase() ?? "store"} administration.` }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }, { name: "robots", content: "noindex" }] }),
  notFoundComponent: () => <p className="text-muted-foreground">Section not found.</p>,
  component: Section,
});

function Section() {
  const { seccion } = Route.useParams();
  const s = sections[seccion];
  if (!s) return <p>Section not found.</p>;
  return <div><h1 className="mb-6 font-display text-3xl font-bold text-primary">{s.title}</h1><s.C /></div>;
}
