import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { countries, fiatCurrencies, preferencesFromMetadata, currencyNotice } from '@/lib/currency-reference';
export function AccountPreferences({ metadata }: { metadata: Record<string, unknown> }) {
  const initial = preferencesFromMetadata(metadata);
  const [country, setCountry] = useState(initial.country);
  const [currency, setCurrency] = useState(initial.currency);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function save() { setBusy(true); const { error } = await supabase.auth.updateUser({ data: { country, preferred_currency: currency } }); setMessage(error ? 'Could not save preferences.' : 'Preferences saved.'); setBusy(false); }
  return <section className="mt-6 space-y-3 border-t border-border pt-4"><label className="grid gap-1 text-sm font-semibold">Profile country<select className="field" value={country} onChange={e => setCountry(e.target.value)}><option value="">Not specified</option>{countries.map(c => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}</select></label><label className="grid gap-1 text-sm font-semibold">Preferred display currency<select className="field" value={currency} onChange={e => setCurrency(e.target.value)}>{fiatCurrencies.map(c => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}</select></label><p className="text-xs text-muted-foreground">{currencyNotice} Profile country is not shipping or billing country; email is never used to infer them.</p><Button onClick={() => void save()} disabled={busy}>Save preferences</Button><p role="status" className="text-sm">{message}</p></section>;
}
