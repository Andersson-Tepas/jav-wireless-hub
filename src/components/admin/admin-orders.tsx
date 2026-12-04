import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { retryOrderNotification, updateAdminOrder } from "@/lib/admin.functions";
import type { orderStatusInput } from "@/lib/admin.schemas";
import { isRetryableNotificationStatus, notificationStatusLabel } from "@/lib/order-status-notifications";
import { selectionLabel } from "@/lib/variants";
import { money } from "@/lib/cart";
import { allStatusesFor, deliveryLabels, paymentLabels, statusLabels } from "@/lib/site-data";
import { fmt, paymentStatusLabels, useAdminOrders, useAdminRequests, useInvalidate } from "./shared";
import { PaymentFeeEstimator, useInternationalQuoteSettings } from "./payment-fee-estimator";
import type { z } from "zod";

type OrderPatch = z.input<typeof orderStatusInput>;
type NotificationOutcome = { notificationId: string | null; status: string; reason?: string; error?: string } | null;

function toastNotificationOutcome(n: NotificationOutcome, onError?: (id: string, err: string) => void) {
  if (!n) return;
  if (n.status === "accepted") toast.info("Customer status email accepted by provider");
  else if (n.status === "suppressed") toast.info("Customer email suppressed (recipient unsubscribed or bounced)");
  else if (n.status === "skipped") toast.info(n.reason ?? "Customer email skipped for this update");
  else if (n.status === "failed") {
    if (n.notificationId && n.error) onError?.(n.notificationId, n.error);
    toast.warning(`Order saved, but customer email failed${n.error ? `: ${n.error}` : ""}. Use Retry email to send again.`);
  }
}

function useUpdateOrder(onNotificationError?: (id: string, err: string) => void) {
  const invalidate = useInvalidate();
  const runUpdate = useServerFn(updateAdminOrder);
  return async (id: string, patch: OrderPatch, msg = "Order updated") => {
    try {
      const res = await runUpdate({ data: { orderId: id, patch } });
      toast.success(msg);
      toastNotificationOutcome(res.notification, onNotificationError);
      invalidate("admin-orders", "admin-notifications");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update order");
    }
  };
}

function useRetryNotification() {
  const invalidate = useInvalidate();
  const runRetry = useServerFn(retryOrderNotification);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const recordError = (id: string, err: string) => setErrors((prev) => ({ ...prev, [id]: err }));

  const retry = async (notificationId: string) => {
    setRetryingId(notificationId);
    try {
      const res = await runRetry({ data: { notificationId } });
      if (res.status === "accepted") {
        setErrors((prev) => { const next = { ...prev }; delete next[notificationId]; return next; });
        toast.success("Customer status email accepted by provider");
      } else if (res.status === "failed") {
        if (res.error) recordError(notificationId, res.error);
        toast.error(`Email retry failed${res.error ? `: ${res.error}` : ""}`);
      } else {
        toast.info(res.reason ?? notificationStatusLabel(res.status));
      }
      invalidate("admin-orders", "admin-notifications");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not retry email";
      recordError(notificationId, msg);
      toast.error(msg);
    } finally {
      setRetryingId(null);
    }
  };

  return { retry, retryingId, errors, recordError };
}

export function Orders() {
  const { data = [] } = useAdminOrders();
  const { retry, retryingId, errors: notifErrors, recordError } = useRetryNotification();
  const update = useUpdateOrder(recordError);
  const { data: feeSettings } = useInternationalQuoteSettings();
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const list = data.filter((o) => o.archived === showArchived && (!status || o.status === status) && (!filter || `${o.order_number} ${o.customer_name} ${o.phone} ${o.email}`.toLowerCase().includes(filter.toLowerCase())));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input className="field max-w-xs" placeholder="Search by order, name, or phone..." value={filter} onChange={(e) => setFilter(e.target.value)} />
        <select className="field max-w-[200px]" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{Object.entries(statusLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button type="button" className="chip" data-active={showArchived} onClick={() => setShowArchived(!showArchived)}>Archived</button>
      </div>
      {!list.length && <p className="text-muted-foreground">No orders.</p>}
      {list.map((o) => (
        <div key={o.id} className="card-soft p-4">
          <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr_1fr]">
            <div>
              <p className="font-display text-xl font-bold text-primary">#{o.order_number}</p>
              <p className="text-sm">{o.customer_name} · {o.phone}</p><p className="text-xs text-muted-foreground">{o.email} · {fmt(o.created_at)}</p>
              <p className="mt-2 text-sm text-muted-foreground">{o.order_items.map((i) => `${i.quantity}× ${i.name}${selectionLabel(i) ? ` — ${selectionLabel(i)}` : ""}`).join(", ")}</p>
              {o.address && <p className="mt-1 text-xs text-muted-foreground">Ship to: {o.address}</p>}
              {o.notes && <p className="mt-1 text-xs text-muted-foreground">Note: {o.notes}</p>}
            </div>
            <div className="text-sm">
              <p><span className="text-muted-foreground">Total:</span> <strong>{money(Number(o.total))}</strong></p>
              <p><span className="text-muted-foreground">Payment:</span> {paymentLabels[o.payment_method]} · <strong>{paymentStatusLabels[o.payment_status]}</strong></p>
              {o.payment_reference && <p><span className="text-muted-foreground">Reference:</span> {o.payment_reference}</p>}
              <p><span className="text-muted-foreground">Delivery:</span> {deliveryLabels[o.delivery_method]}</p>
              {o.tracking_number && <p><span className="text-muted-foreground">Tracking:</span> {o.carrier} {o.tracking_number}</p>}
            </div>
            <div className="space-y-2">
              <label className="grid gap-1 text-xs font-semibold">Status
                <select className="field" value={o.status} onChange={(e) => update(o.id, { status: e.target.value as OrderPatch["status"] })}>{allStatusesFor(o.delivery_method).map((s) => <option key={s} value={s}>{statusLabels[s]}</option>)}</select>
              </label>
              {o.delivery_method === "shipping" && <TrackingInput o={o} onSave={(carrier, tracking_number) => update(o.id, { carrier, tracking_number })} />}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" onClick={() => setOpen(open === o.id ? null : o.id)}><ChevronDown /> History</Button>
                <Button size="sm" variant="ghost" onClick={() => update(o.id, { archived: !o.archived }, o.archived ? "Order restored" : "Order archived")}>{o.archived ? "Restore" : "Archive"}</Button>
              </div>
            </div>
          </div>
          {open === o.id && feeSettings && (o.payment_method === "card" || o.payment_method === "paypal") && <div className="mt-4"><PaymentFeeEstimator compact settings={feeSettings} total={Number(o.total)} paymentCountry="" processor={o.payment_method === "card" ? "stripe" : "paypal"} /></div>}
          {open === o.id && <p className="mt-3 text-xs text-muted-foreground">Actual provider fee: {o.provider_actual_fee === null ? "Unavailable — not settled or not supplied by provider" : `${money(Number(o.provider_actual_fee))} ${o.provider_fee_currency ?? ""}`} · Actual net: {o.provider_actual_fee !== null && o.provider_fee_currency === "USD" ? money(Number(o.total) - Number(o.provider_actual_fee)) : "Unavailable"}</p>}
          {open === o.id && (
            <div className="mt-4 space-y-4 border-t border-border pt-3 text-sm">
              <ol className="space-y-1">
                {[...o.order_status_history].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((h, i) => (
                  <li key={h.id ?? i} className="flex flex-wrap justify-between gap-2"><span>{h.previous_status ? `${statusLabels[h.previous_status] ?? h.previous_status} → ` : ""}<strong>{statusLabels[h.status] ?? h.status}</strong></span><span className="text-muted-foreground">{h.changed_by_email ?? "System / customer"} · {fmt(h.created_at)}</span></li>
                ))}
              </ol>
              <div className="border-t border-border pt-3">
                <p className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Email notifications (manual retry only)</p>
                {o.notifications?.length ? (
                  <ul className="space-y-2">
                    {[...o.notifications].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((n) => (
                      <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-semibold text-foreground">{notificationStatusLabel(n.status)}</span>
                          <span className="text-muted-foreground"> · {n.recipient} · {fmt(n.created_at)}</span>
                          {notifErrors[n.id] && <p className="mt-0.5 text-destructive">Last error: {notifErrors[n.id]}</p>}
                        </div>
                        {n.channel === "email" && isRetryableNotificationStatus(n.status) && (
                          <Button size="sm" variant="outline" disabled={retryingId === n.id} onClick={() => retry(n.id)}>
                            {retryingId === n.id ? "Retrying…" : "Retry email"}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">No status emails recorded for this order yet.</p>
                )}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function TrackingInput({ o, onSave }: { o: { carrier: string | null; tracking_number: string | null }; onSave: (c: string | null, t: string | null) => void }) {
  const [carrier, setCarrier] = useState(o.carrier ?? "");
  const [num, setNum] = useState(o.tracking_number ?? "");
  return <div className="flex gap-2"><input className="field h-9" placeholder="Carrier" value={carrier} onChange={(e) => setCarrier(e.target.value)} /><input className="field h-9" placeholder="Tracking no." value={num} onChange={(e) => setNum(e.target.value)} /><Button size="sm" variant="outline" onClick={() => onSave(carrier || null, num || null)}>Save</Button></div>;
}

export function Payments() {
  const { data: orders = [] } = useAdminOrders();
  const { data: reqs = [] } = useAdminRequests();
  const invalidate = useInvalidate();
  const runUpdateOrder = useServerFn(updateAdminOrder);
  const [filter, setFilter] = useState("pending");
  const rows = useMemo(() => [
    ...orders.map((o) => ({ kind: "order" as const, id: o.id, code: `#${o.order_number}`, customer: o.customer_name, method: o.payment_method, reference: o.payment_reference, status: o.payment_status, total: Number(o.total), created_at: o.created_at })),
    ...reqs.map((r) => ({ kind: "service" as const, id: r.id, code: r.reference, customer: r.customer_name, method: r.payment_method, reference: r.payment_reference, status: r.payment_status, total: r.amount === null ? null : Number(r.amount), created_at: r.created_at })),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at)), [orders, reqs]);
  const list = rows.filter((r) => !filter || r.status === filter);

  async function setStatus(r: (typeof rows)[number], payment_status: string) {
    if (r.kind === "order") {
      try {
        const res = await runUpdateOrder({
          data: {
            orderId: r.id,
            patch: {
              payment_status: payment_status as OrderPatch["payment_status"],
              ...(payment_status === "confirmed" ? { status: "payment_confirmed" as const } : {}),
            },
          },
        });
        toast.success(`Payment ${paymentStatusLabels[payment_status]?.toLowerCase()}`);
        toastNotificationOutcome(res.notification);
        invalidate("admin-orders", "admin-requests", "admin-notifications");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Could not update");
      }
      return;
    }
    const { error } = await supabase.from("service_requests").update({ payment_status, updated_at: new Date().toISOString() }).eq("id", r.id);
    if (error) { toast.error("Could not update"); return; }
    toast.success(`Payment ${paymentStatusLabels[payment_status]?.toLowerCase()}`); invalidate("admin-orders", "admin-requests");
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">Verify Zelle confirmation numbers with your bank before approving payments. Card and PayPal are demos; card information is never stored.</p>
      <div className="flex gap-2">{([["pending", "Pending"], ["confirmed", "Confirmed"], ["rejected", "Rejected"], ["", "All"]] as const).map(([k, l]) => <button key={k} type="button" className="chip" data-active={filter === k} onClick={() => setFilter(k)}>{l}</button>)}</div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-surface text-left text-xs uppercase text-muted-foreground"><tr><th className="p-3">Order / Ref.</th><th>Customer</th><th>Method</th><th>Reference</th><th>Total</th><th>Date</th><th>Status</th></tr></thead>
          <tbody className="divide-y divide-border">{list.map((r) => (
            <tr key={r.kind + r.id}>
              <td className="p-3 font-semibold">{r.code}<div className="text-xs font-normal text-muted-foreground">{r.kind === "order" ? "Order" : "Service"}</div></td>
              <td>{r.customer}</td><td>{paymentLabels[r.method] ?? r.method}</td><td className="max-w-[160px] truncate">{r.reference ?? "—"}</td>
              <td className="font-semibold">{r.total !== null ? money(r.total) : "—"}</td><td className="text-muted-foreground">{fmt(r.created_at)}</td>
              <td><select className="field h-9 w-36" value={r.status} onChange={(e) => setStatus(r, e.target.value)}>{Object.entries(paymentStatusLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
            </tr>))}</tbody>
        </table>
        {!list.length && <p className="p-4 text-muted-foreground">No payments in this view.</p>}
      </div>
    </div>
  );
}

export function Customers() {
  const { data: orders = [] } = useAdminOrders();
  const { data: reqs = [] } = useAdminRequests();
  const { data: profiles = [], isLoading } = useQuery({ queryKey: ["admin-customers"], queryFn: async () => {
    const [{ data: p }, { data: admins }] = await Promise.all([
      supabase.from("customer_profiles").select("*").order("created_at", { ascending: false }),
      supabase.from("user_roles").select("user_id").eq("role", "admin"),
    ]);
    const adminIds = new Set((admins ?? []).map((a) => a.user_id));
    return (p ?? []).filter((x) => !adminIds.has(x.user_id));
  } });
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const list = profiles.filter((p) => `${p.full_name} ${p.email} ${p.phone ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  if (isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (!profiles.length) return <p className="text-muted-foreground">No customers yet.</p>;
  return (
    <div className="space-y-4">
      <input className="field max-w-sm" placeholder="Search by name, email, or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="divide-y divide-border rounded-xl border border-border">
        {list.map((p) => {
          const email = p.email.toLowerCase();
          const os = orders.filter((o) => o.email.toLowerCase() === email);
          const rs = reqs.filter((r) => r.email.toLowerCase() === email);
          const name = p.full_name || p.email.split("@")[0] || "Customer";
          const isOpen = open === p.user_id;
          return (
            <div key={p.user_id}>
              <button type="button" onClick={() => setOpen(isOpen ? null : p.user_id)} className="flex w-full flex-wrap items-center gap-3 p-3 text-left text-sm hover:bg-surface">
                {p.avatar_url ? <img src={p.avatar_url} alt="" referrerPolicy="no-referrer" className="h-10 w-10 rounded-full object-cover" /> : <span className="grid h-10 w-10 place-items-center rounded-full bg-primary font-bold text-primary-foreground">{name[0]?.toUpperCase()}</span>}
                <span className="min-w-[180px] flex-1"><span className="font-semibold">{name}</span><span className="block text-xs text-muted-foreground">{p.email}</span></span>
                <span className="w-32 text-muted-foreground">{p.phone || "—"}</span>
                <span className="w-24 text-xs text-muted-foreground">{p.provider === "google" ? "Google" : "Email"}</span>
                <span className="w-36 text-muted-foreground">Joined: {new Date(p.created_at).toLocaleDateString("en-US")}</span>
                <span className="text-xs">{os.length} orders · {rs.length} requests</span>
                <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? "rotate-180" : ""}`} />
              </button>
              {isOpen && (
                <div className="grid gap-6 bg-surface p-4 text-sm md:grid-cols-2">
                  <div>
                    <h3 className="mb-2 font-bold text-primary">Orders ({os.length})</h3>
                    {os.length ? <ul className="space-y-2">{os.map((o) => <li key={o.id} className="card-soft flex flex-wrap justify-between gap-2 p-3"><span><strong>#{o.order_number}</strong> · {fmt(o.created_at)}</span><span>{statusLabels[o.status] ?? o.status} · <strong>{money(Number(o.total))}</strong></span></li>)}</ul> : <p className="text-muted-foreground">No orders.</p>}
                  </div>
                  <div>
                    <h3 className="mb-2 font-bold text-primary">Requests ({rs.length})</h3>
                    {rs.length ? <ul className="space-y-2">{rs.map((r) => <li key={r.id} className="card-soft flex flex-wrap justify-between gap-2 p-3"><span><strong>{r.reference}</strong> · {r.service_name}</span><span className="text-muted-foreground">{fmt(r.created_at)}</span></li>)}</ul> : <p className="text-muted-foreground">No requests.</p>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {!list.length && <p className="p-3 text-muted-foreground">No results.</p>}
      </div>
    </div>
  );
}

export function Tracking() {
  const { data: orders = [] } = useAdminOrders();
  const { data: notes = [] } = useQuery({ queryKey: ["admin-notifications"], queryFn: async () => (await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(100)).data ?? [] });
  const { retry, retryingId, errors: notifErrors } = useRetryNotification();
  const active = orders.filter((o) => !o.archived && !["delivered", "picked_up", "cancelled"].includes(o.status));
  return (
    <div className="space-y-8">
      <div>
        <h2 className="mb-2 font-bold text-primary">Orders in progress ({active.length})</h2>
        <p className="mb-3 text-sm text-muted-foreground">Customers see each update on the Tracking page within seconds, without refreshing.</p>
        <ul className="divide-y divide-border rounded-xl border border-border text-sm">
          {active.map((o) => <li key={o.id} className="flex flex-wrap justify-between gap-2 p-3"><span><strong>#{o.order_number}</strong> · {o.customer_name} · {deliveryLabels[o.delivery_method]}</span><span className="font-semibold text-primary">{statusLabels[o.status]}<span className="ml-2 font-normal text-muted-foreground">{fmt(o.updated_at)}</span></span></li>)}
          {!active.length && <li className="p-3 text-muted-foreground">No orders in progress.</li>}
        </ul>
      </div>
      <div>
        <h2 className="mb-2 font-bold text-primary">Customer notifications</h2>
        <p className="mb-3 text-sm text-muted-foreground">Transactional emails dispatch immediately after committed status changes. There is no automatic background retry worker—use Retry email for queued or failed rows.</p>
        <div className="space-y-2">{notes.map((n) => (
          <div key={n.id} className="card-soft flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <div className="min-w-0">
              <p>{n.message}</p>
              <p className="text-xs text-muted-foreground">{n.recipient} · <strong>{notificationStatusLabel(n.status)}</strong> · {fmt(n.created_at)}</p>
              {notifErrors[n.id] && <p className="text-xs text-destructive">Last error: {notifErrors[n.id]}</p>}
            </div>
            {n.channel === "email" && isRetryableNotificationStatus(n.status) && (
              <Button size="sm" variant="outline" disabled={retryingId === n.id} onClick={() => retry(n.id)}>
                {retryingId === n.id ? "Retrying…" : "Retry email"}
              </Button>
            )}
          </div>
        ))}{!notes.length && <p className="text-muted-foreground">No notifications.</p>}</div>
      </div>
    </div>
  );
}
