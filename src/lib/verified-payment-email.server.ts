import { supabaseAdmin } from '@/integrations/supabase/client.server';
// Only verified provider callbacks call this helper. Status changes and tracking reads never send paid emails.
export async function sendVerifiedOrderPaymentEmail(orderId: string) {
  const { data: order, error } = await supabaseAdmin.from('orders').select('id,order_number,customer_name,email,total,delivery_method,payment_status,provider_payment_verified,paid_email_sent_at').eq('id',orderId).single();
  if(error) throw new Error('Could not read verified order');
  if(!order.provider_payment_verified || order.payment_status !== 'confirmed' || order.paid_email_sent_at) return;
  const { data: config } = await supabaseAdmin.from('settings').select('value').eq('key','whatsapp').maybeSingle();
  const phone = config?.value?.replace(/\D/g,'');
  const text = `Order ${order.order_number}: ${order.delivery_method === 'pickup' ? 'confirm pickup / confirmar recogida' : 'confirm delivery quote by destination, package weight and dimensions / confirmar cotización de entrega'}`;
  const contactUrl = phone ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : 'https://javwireless.app/contacto';
  const { sendTemplateEmail } = await import('./email-templates/send-email');
  await sendTemplateEmail('verified-order-payment', order.email, { templateData: { name: order.customer_name, reference: order.order_number, delivery: order.delivery_method, total: Number(order.total).toFixed(2), contactUrl }, idempotencyKey: `verified-paid-order-${order.id}` });
  const { error: updateError } = await supabaseAdmin.from('orders').update({ paid_email_sent_at: new Date().toISOString() }).eq('id',order.id).is('paid_email_sent_at',null);
  if(updateError) throw new Error('Could not record payment email delivery');
}
