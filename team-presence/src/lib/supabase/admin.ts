import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/env";

/**
 * عميل بصلاحيات service role — يتجاوز RLS.
 * يُستخدم فقط داخل Server Actions / Route Handlers بعد التحقق من أن المستخدم أدمن.
 * الحزمة "server-only" تمنع استيراد هذا الملف في أي كود يصل للمتصفح.
 */
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY غير معرّف");
  return createClient(SUPABASE_URL, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
