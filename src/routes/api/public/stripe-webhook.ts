import { verifiedPaymentMatches } from "@/lib/delivery-confirmation";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/stripe-webhook")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["STRIPE_WEBHOOK_SECRET"];
        if (!secret) return new Response("Webhook not configured", { status: 500 });
        const body = await request.text();
        const { verifyStripeSignature } = await import("@/lib/stripe.server");
        if (!verifyStripeSignature(body, request.headers.get("stripe-signature"), secret)) return new Response("Invalid signature", { status: 400 });

        const event = JSON.parse(body) as { type: string; data: { object: { amount_total?: number; currency?: string; payment_status?: string; payment_intent?: string; id: string; metadata?: Record<string, string> } } };
        const s = event.data.object;
        const paidEvent = event.type === "checkout.session.async_payment_succeeded" || (event.type === "checkout.session.completed" && s.payment_status === "paid");
        if (!paidEvent || !s.metadata?.["id"]) return new Response("ignored");

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const ref = s.payment_intent ?? s.id;
        if (s.metadata["kind"] === "order") {
          const { data: order, error: orderError } = await supabaseAdmin.from("orders").select("id,total,payment_method,payment_status,provider_payment_verified").eq("id",s.metadata["id"]).maybeSingle();
          if(orderError) return new Response("Payment verification unavailable", { status: 503 });
          if(!order || order.payment_method !== "card" || !verifiedPaymentMatches(Number(order.total), s.amount_total ?? -1, s.currency ?? "")) return new Response("Payment amount/currency mismatch", { status: 400 });
          const { error } = await supabaseAdmin.rpc("verify_provider_order_payment", { _order_id: order.id, _method: "card", _reference: ref, _amount_minor: s.amount_total ?? -1, _currency: s.currency ?? "" });
          if(error) return new Response("Payment update unavailable", { status: 503 });
          const { readStripeSettlementFee } = await import("@/lib/stripe.server");
          const settled = s.payment_intent ? await readStripeSettlementFee(s.payment_intent) : null;
          if(settled) await supabaseAdmin.from("orders").update({ provider_actual_fee: settled.fee, provider_fee_currency: settled.currency }).eq("id",order.id).eq("provider_payment_verified",true);
          try { const { sendVerifiedOrderPaymentEmail } = await import("@/lib/verified-payment-email.server"); await sendVerifiedOrderPaymentEmail(order.id); } catch { return new Response("Payment saved; confirmation retry needed", { status: 503 }); }
        } else if (s.metadata["kind"] === "service") {
          await supabaseAdmin.from("service_requests").update({ payment_status: "confirmed", payment_reference: ref })
            .eq("id", s.metadata["id"]).eq("payment_method", "card").eq("payment_status", "pending");
        }
        return new Response("ok");
      },
    },
  },
});
