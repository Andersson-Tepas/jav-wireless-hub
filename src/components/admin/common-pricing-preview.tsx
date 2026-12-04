import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { commonRetailPrice } from '@/lib/commercial-pricing';
import type { Tables } from '@/integrations/supabase/types';
import { money } from '@/lib/cart';
export function CommonPricingPreview({ settings }: { settings: Tables<'international_quote_settings'> }) {
  const client = useQueryClient();
  const [enabled, setEnabled] = useState(settings.domestic_common_pricing_enabled);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { data = [] } = useQuery({ queryKey: ['admin-common-pricing-preview'], queryFn: async () => { const { data, error } = await supabase.from('products').select('id,name,price,product_variants(price_override,active)').eq('active',true).is('archived_at',null).order('name').limit(1000); if(error) throw error; return data; } });
  const config = { enabled: true, stripe_rate: settings.stripe_domestic_rate, stripe_fixed: settings.stripe_domestic_fixed, paypal_rate: settings.paypal_domestic_rate, paypal_fixed: settings.paypal_domestic_fixed };
  async function save() {
    if (!window.confirm(`${enabled ? 'Enable' : 'Disable'} common retail pricing across the storefront and all payment methods? Base prices, promotions and historical orders are preserved.`)) return;
    setBusy(true); const { error } = await supabase.from('international_quote_settings').update({ domestic_common_pricing_enabled: enabled }).eq('id',true); setBusy(false);
    if(error) { setMessage(error.message); return; } setMessage('Common pricing setting saved.'); await client.invalidateQueries();
  }
  return <section className="space-y-3 border-t border-border pt-4"><h3 className="font-bold text-primary">Domestic common retail price · preview before enabling</h3><p className="text-xs text-muted-foreground">Default OFF. Same merchandise price for card, PayPal and Zelle. Uses the maximum standard domestic processor gross-up, not the sum; no 20% international markup. Foreign instruments and provider conversion may cost more; this is not an actual settlement fee. No rate is inferred from email or destination.</p><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />Enable common domestic catalog pricing</label><div className="max-h-60 overflow-auto"><table className="w-full text-left text-xs"><thead><tr><th className="py-2">Product / variant price</th><th>Base USD</th><th>Preview USD</th></tr></thead><tbody>{data.map(p => <tr key={p.id}><td className="py-2">{p.name}{p.product_variants.some(v=>v.active && v.price_override!==null) && <span className="block text-muted-foreground">Variant overrides: {p.product_variants.filter(v=>v.active && v.price_override!==null).map(v=>`${money(Number(v.price_override))} → ${money(commonRetailPrice(Number(v.price_override),config))}`).join('; ')}</span>}</td><td>{money(Number(p.price))}</td><td>{money(commonRetailPrice(Number(p.price),config))}</td></tr>)}</tbody></table></div><Button type="button" disabled={busy} onClick={() => void save()}>Apply explicit pricing choice</Button><p role="status" className="text-sm">{message}</p></section>;
}
