import type { User } from "@supabase/supabase-js";
import { preferencesFromMetadata } from "./currency-reference";

export type CustomerFormFields = {
  customer_name: string;
  email: string;
  phone: string;
  address: string;
  notes: string;
};

export type CustomerPrefill = {
  customer_name: string;
  email: string;
  phone: string;
  preferred_currency: string;
};

type ProfileRow = {
  full_name?: string | null;
  email?: string | null;
  phone?: string | null;
} | null;

const clean = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function extractCustomerPrefill(user: Pick<User, "email" | "phone" | "user_metadata"> | null | undefined, profile?: ProfileRow): CustomerPrefill {
  if (!user) return { customer_name: "", email: "", phone: "", preferred_currency: "USD" };
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const customer_name = clean(profile?.full_name) || clean(meta["full_name"]) || clean(meta["name"]);
  const email = clean(profile?.email) || clean(user.email);
  const phone = clean(profile?.phone) || clean(meta["phone"]) || clean(user.phone);
  const preferred_currency = preferencesFromMetadata(meta).currency;
  return { customer_name, email, phone, preferred_currency };
}

export function mergeCustomerPrefill(
  current: CustomerFormFields,
  prefill: CustomerPrefill,
  touched: ReadonlySet<keyof CustomerFormFields>,
): CustomerFormFields {
  return {
    ...current,
    customer_name: touched.has("customer_name") || current.customer_name ? current.customer_name : prefill.customer_name,
    email: touched.has("email") || current.email ? current.email : prefill.email,
    phone: touched.has("phone") || current.phone ? current.phone : prefill.phone,
  };
}