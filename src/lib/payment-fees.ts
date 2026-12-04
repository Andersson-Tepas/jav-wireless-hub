export type ProcessorRate = { percent: number; fixed: number };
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
