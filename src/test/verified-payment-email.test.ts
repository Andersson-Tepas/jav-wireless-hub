// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(()=>({send:vi.fn(), from:vi.fn()}));
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{from:mocks.from}}));
vi.mock('@/lib/email-templates/send-email',()=>({sendTemplateEmail:mocks.send}));
import { sendVerifiedOrderPaymentEmail } from '@/lib/verified-payment-email.server';
function setup(verified:boolean,status:string,sent:string|null=null) {
 const order={id:'fixture-order',order_number:'JW-42',customer_name:'Jimmy',email:'fixture@example.invalid',total:100,delivery_method:'pickup',payment_status:status,provider_payment_verified:verified,paid_email_sent_at:sent};
 const update={eq:vi.fn(),is:vi.fn().mockResolvedValue({error:null})};update.eq.mockReturnValue(update);
 const orderChain={select:vi.fn(),eq:vi.fn(),single:vi.fn().mockResolvedValue({data:order,error:null}),update:vi.fn().mockReturnValue(update)};orderChain.select.mockReturnValue(orderChain);orderChain.eq.mockReturnValue(orderChain);
 const configChain={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:{value:'+1 555 123 4567'},error:null})};configChain.select.mockReturnValue(configChain);configChain.eq.mockReturnValue(configChain);
 mocks.from.mockImplementation((table:string)=>table==='orders'?orderChain:configChain);
 return {order,update,orderChain};
}
describe('paid email authenticated-event boundary (mock only)',()=>{
 beforeEach(()=>{vi.clearAllMocks();mocks.send.mockResolvedValue({});});
 it('sends no email for pending Zelle or manually confirmed unverified payment',async()=>{setup(false,'pending');await sendVerifiedOrderPaymentEmail('fixture-order');expect(mocks.send).not.toHaveBeenCalled();setup(false,'confirmed');await sendVerifiedOrderPaymentEmail('fixture-order');expect(mocks.send).not.toHaveBeenCalled();});
 it('uses configured official contact, pickup copy, amount and stable idempotency key only after proof',async()=>{const fixture=setup(true,'confirmed');await sendVerifiedOrderPaymentEmail('fixture-order');expect(mocks.send).toHaveBeenCalledWith('verified-order-payment','fixture@example.invalid',expect.objectContaining({idempotencyKey:'verified-paid-order-fixture-order',templateData:expect.objectContaining({name:'Jimmy',reference:'JW-42',delivery:'pickup',total:'100.00',contactUrl:expect.stringContaining('https://wa.me/15551234567')})}));expect(fixture.update.is).toHaveBeenCalledWith('paid_email_sent_at',null);});
 it('does not send an already recorded event again and retains retry capability on email failure',async()=>{setup(true,'confirmed','2026-12-04T00:00:00Z');await sendVerifiedOrderPaymentEmail('fixture-order');expect(mocks.send).not.toHaveBeenCalled();const fixture=setup(true,'confirmed');mocks.send.mockRejectedValue(new Error('mock email failure'));await expect(sendVerifiedOrderPaymentEmail('fixture-order')).rejects.toThrow('mock email failure');expect(fixture.orderChain.update).not.toHaveBeenCalled();});
});
