import { describe, expect, it } from 'vitest';
import { commonRetailPrice } from '@/lib/commercial-pricing';
import { deliveryConfirmation, verifiedPaymentMatches } from '@/lib/delivery-confirmation';
import { canChargeCurrency, countries, currencyMinorUnits, preferencesFromMetadata, isFiatCurrency } from '@/lib/currency-reference';
import { internationalQuoteSchema, deliveryDetailsSchema } from '@/lib/international-quote.schemas';
import { grossUpTarget } from '@/lib/payment-fees';
const config = { enabled: true, stripe_rate: 0.029, stripe_fixed: 0.30, paypal_rate: 0.0349, paypal_fixed: 0.49 };
describe('common commercial pricing',()=>{
 it.each([[100,104.13],[500,518.59],[1000,1036.67]])('uses max, not sum, of standard overhead gross-ups for $%s',(base,expected)=>{ expect(commonRetailPrice(base,config)).toBe(expected); expect(commonRetailPrice(base,{...config,enabled:false})).toBe(base); });
 it('rejects invalid rates and unsupported numerical inputs',()=>{ expect(()=>grossUpTarget(100,{percent:NaN,fixed:.3})).toThrow(); expect(()=>grossUpTarget(-1,{percent:.029,fixed:.3})).toThrow(); });
});
describe('currency and country boundaries',()=>{
 it('has all 249 ISO territories and does not infer country from email',()=>{expect(countries).toHaveLength(249); expect(preferencesFromMetadata({email:'buyer@example.es'})).toEqual({country:'',currency:'USD'}); expect(preferencesFromMetadata({country:'ES',preferred_currency:'EUR'})).toEqual({country:'ES',currency:'EUR'});});
 it('rounds zero/three decimal reference currencies but allows USD payments only',()=>{ expect(currencyMinorUnits(123.6,'JPY')).toBe(124); expect(currencyMinorUnits(1.2346,'KWD')).toBe(1235); expect(currencyMinorUnits(1.235,'USD')).toBe(124); expect(canChargeCurrency('USD')).toBe(true); expect(canChargeCurrency('JPY')).toBe(false); expect(canChargeCurrency('EUR')).toBe(false); expect(isFiatCurrency('BTC')).toBe(false); });
});
describe('verified paid confirmation',()=>{
 it('requires exact provider amount and USD, rejecting pending/mismatched amounts',()=>{ expect(verifiedPaymentMatches(100,10000,'usd')).toBe(true); expect(verifiedPaymentMatches(100,9999,'USD')).toBe(false); expect(verifiedPaymentMatches(100,10000,'EUR')).toBe(false); expect(verifiedPaymentMatches(100,10000.1,'USD')).toBe(false); });
 it('never labels a pending payment paid and keeps verified pickup separate',()=>{ expect(deliveryConfirmation('Jimmy','JW-42','shipping',false).title).toBe('Payment pending / Pago pendiente'); expect(deliveryConfirmation('Jimmy','JW-42','pickup',true).title).toBe('Payment verified · Pickup / Pago verificado · Recogida'); expect(deliveryConfirmation('Jimmy','JW-42','shipping',true).title).toBe('Payment verified / Pago verificado'); });
});
describe('delivery quotes',()=>{
 const request = {checkout_key:crypto.randomUUID(),customer_name:'Jimmy Owner',email:'jimmy@example.invalid',phone:'5551234567',recipient_name:'Recipient Person',recipient_phone:'5557654321',destination_country:'US',region:'New York',city:'Albany',postal_code:'12201',street_address:'123 Example Street',quote_scope:'domestic',items:[{id:crypto.randomUUID(),quantity:1}]};
 it('accepts structured US domestic quotes without payment and rejects foreign domestic or payment injection',()=>{expect(internationalQuoteSchema.safeParse(request).success).toBe(true); expect(internationalQuoteSchema.safeParse({...request,destination_country:'ES'}).success).toBe(false); expect(internationalQuoteSchema.safeParse({...request,payment_method:'card'}).success).toBe(false); expect(internationalQuoteSchema.safeParse({...request,destination_country:'ZZ',quote_scope:'international'}).success).toBe(false);});
 it('validates measured package units and nonnegative actual charges',()=>{const d={measured_package:{weight:2,weight_unit:'lb',length:10,width:8,height:5,dimension_unit:'in',billable_weight:3},carrier:'Carrier',carrier_service:'Ground',tracking_number:'',insurance_cost:0,sales_tax:0,complete_price_reviewed:true};expect(deliveryDetailsSchema.safeParse(d).success).toBe(true);expect(deliveryDetailsSchema.safeParse({...d,insurance_cost:-1}).success).toBe(false);expect(deliveryDetailsSchema.safeParse({...d,measured_package:{...d.measured_package,weight_unit:'oz'}}).success).toBe(false);});
});
