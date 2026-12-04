import reference from './iso-reference.json';
export const countries = reference.countries;
export const fiatCurrencies = reference.currencies.filter(c => !['BOV','CHE','CHW','CLF','COU','MXV','USN','UYI','UYW'].includes(c.code));
export const isCountry = (code: string) => countries.some(c => c.code === code);
export const isFiatCurrency = (code: string) => fiatCurrencies.some(c => c.code === code);
export function currencyDigits(currency: string) {
  if (!isFiatCurrency(currency)) throw new Error('Unknown fiat currency');
  return fiatCurrencies.find(c => c.code === currency)?.minor_units;
}
export function currencyMinorUnits(amount: number, currency: string) {
  if (!Number.isFinite(amount) || amount < 0) throw new Error('Invalid amount');
  const digits = currencyDigits(currency);
  if (digits === undefined) throw new Error('Unknown currency precision');
  return Math.round((amount + Number.EPSILON) * 10 ** digits);
}
// Reference lists are not provider capability lists. This installation charges USD only.
export const canChargeCurrency = (code: string) => code === 'USD';
export const currencyNotice = 'Payment is in USD only. Preferred currency does not convert prices. No verified exchange-rate service is configured; your provider may apply its own conversion.';
export function preferencesFromMetadata(metadata: Record<string, unknown>) {
  const country = typeof metadata['country'] === 'string' && isCountry(metadata['country']) ? metadata['country'] : '';
  const currency = typeof metadata['preferred_currency'] === 'string' && isFiatCurrency(metadata['preferred_currency']) ? metadata['preferred_currency'] : 'USD';
  return { country, currency };
}
