import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { orderStatusInput } from "./admin.schemas";

const uploadSchema = z.object({
  filename: z.string().max(120),
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  base64: z.string().max(7_500_000),
});

/** Uploads a product photo. Only admins; returns a long-lived link stored on the product. */
export const uploadProductImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => uploadSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (isAdmin !== true) throw new Error("Administrators only");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ext = data.contentType.split("/")[1];
    const path = `${crypto.randomUUID()}.${ext}`;
    const bytes = Uint8Array.from(atob(data.base64), (c) => c.charCodeAt(0));
    const up = await supabaseAdmin.storage.from("product-images").upload(path, bytes, { contentType: data.contentType });
    if (up.error) throw new Error("Could not upload the image");
    const signed = await supabaseAdmin.storage.from("product-images").createSignedUrl(path, 60 * 60 * 24 * 365 * 10);
    if (signed.error || !signed.data) throw new Error("Could not generate the link");
    return { url: signed.data.signedUrl };
  });

const updateOrderSchema = z.object({
  orderId: z.string().uuid(),
  patch: orderStatusInput,
});

/** Updates an order as admin and dispatches a transactional email on real eligible status changes. */
export const updateAdminOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => updateOrderSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (isAdmin !== true) throw new Error("Administrators only");
    const { updateAdminOrderCore } = await import("./order-status-notifications.server");
    return updateAdminOrderCore({ supabase: context.supabase, orderId: data.orderId, patch: data.patch });
  });

/** Retries a pending or failed order status email notification using its stable transition key. */
export const retryOrderNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ notificationId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (isAdmin !== true) throw new Error("Administrators only");
    const { retryOrderNotificationCore } = await import("./order-status-notifications.server");
    return retryOrderNotificationCore(data.notificationId);
  });
