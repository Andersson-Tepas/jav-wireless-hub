export type ProcessorRate = { percent: number; fixed: number };
export type DomesticProcessorRates = { stripe: ProcessorRate; paypal: ProcessorRate };

export const DEFAULT_DOMESTIC_PROCESSOR_RATES: DomesticProcessorRates = {
  stripe: { percent: 0.029, fixed: 0.3 },
  paypal: { percent: 0.0349, fixed: 0.49 },
};

export type InternationalFeeSettings = {
  stripe_domestic_rate: number;
  stripe_domestic_fixed: number;
  stripe_international_rate: number;
  stripe_international_fixed: number;
  paypal_domestic_rate: number;
  paypal_domestic_fixed: number;
  paypal_international_rate: number;
  paypal_international_fixed: number;
  conservative_rate: number;
  conservative_fixed: number;
};

export const cents = (value: number) => Math.round((value + Number.EPSILON) * 100);
export const dollars = (value: number) => value / 100;

export function estimateProcessorFee(total: number, rate: ProcessorRate): number {
  if (!Number.isFinite(total) || total < 0 || !Number.isFinite(rate.percent) || !Number.isFinite(rate.fixed) || rate.percent < 0 || rate.percent >= 1 || rate.fixed < 0) throw new Error("Invalid fee estimate input");
  return dollars(Math.round(cents(total) * rate.percent) + cents(rate.fixed));
}

export function grossUpTarget(target: number, rate: ProcessorRate): number {
  if (!Number.isFinite(target) || target < 0 || !Number.isFinite(rate.percent) || !Number.isFinite(rate.fixed) || rate.percent < 0 || rate.percent >= 1 || rate.fixed < 0) throw new Error("Invalid gross-up input");
  let charge = Math.ceil((cents(target) + cents(rate.fixed)) / (1 - rate.percent));
  while (charge - cents(estimateProcessorFee(dollars(charge), rate)) < cents(target)) charge += 1;
  return dollars(charge);
}

export function processorEstimate(total: number, rate: ProcessorRate) {
  const fee = estimateProcessorFee(total, rate);
  return { fee, retained: dollars(cents(total) - cents(fee)), grossUp: grossUpTarget(total, rate) };
}

export function feeRate(settings: InternationalFeeSettings, processor: "stripe" | "paypal", paymentCountry: string): ProcessorRate {
  const international = paymentCountry.toUpperCase() !== "US";
  return processor === "stripe"
    ? { percent: international ? settings.stripe_international_rate : settings.stripe_domestic_rate, fixed: international ? settings.stripe_international_fixed : settings.stripe_domestic_fixed }
    : { percent: international ? settings.paypal_international_rate : settings.paypal_domestic_rate, fixed: international ? settings.paypal_international_fixed : settings.paypal_domestic_fixed };
}

const validRate = (percent: unknown, fixed: unknown): ProcessorRate | null => {
  const p = Number(percent);
  const f = Number(fixed);
  return Number.isFinite(p) && Number.isFinite(f) && p >= 0 && p < 1 && f >= 0 ? { percent: p, fixed: f } : null;
};

export function parsePublicDomesticRates(raw: unknown): DomesticProcessorRates {
  if (!raw || typeof raw !== "object") return DEFAULT_DOMESTIC_PROCESSOR_RATES;
  const r = raw as Record<string, unknown>;
  const stripe = validRate(r["stripe_rate"], r["stripe_fixed"]);
  const paypal = validRate(r["paypal_rate"], r["paypal_fixed"]);
  return {
    stripe: stripe ?? DEFAULT_DOMESTIC_PROCESSOR_RATES.stripe,
    paypal: paypal ?? DEFAULT_DOMESTIC_PROCESSOR_RATES.paypal,
  };
}

export type CheckoutProcessingEstimate =
  | { estimated: true; fee: number; rate: ProcessorRate }
  | { estimated: false; fee: null; rate: null };

export function estimateCheckoutProcessingCost(
  subtotal: number,
  paymentMethod: string,
  rates: DomesticProcessorRates = DEFAULT_DOMESTIC_PROCESSOR_RATES,
): CheckoutProcessingEstimate {
  if (!Number.isFinite(subtotal) || subtotal <= 0) return { estimated: false, fee: null, rate: null };
  if (paymentMethod === "card") return { estimated: true, fee: estimateProcessorFee(subtotal, rates.stripe), rate: rates.stripe };
  if (paymentMethod === "paypal") return { estimated: true, fee: estimateProcessorFee(subtotal, rates.paypal), rate: rates.paypal };
  return { estimated: false, fee: null, rate: null };
}
