// متغيرات عامة (تصل للمتصفح). المفتاح السري SUPABASE_SERVICE_ROLE_KEY لا يُقرأ هنا أبداً.
// نقبل الرابط حتى لو انلصق معه /rest/v1/ أو / في آخره (منسوخ من صفحة Data API)
export const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")
  .trim()
  .replace(/\/(rest|auth|realtime)\/v1\/?$/, "")
  .replace(/\/+$/, "");
export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export const APP_TIMEZONE = process.env.NEXT_PUBLIC_APP_TIMEZONE || "Asia/Riyadh";

/** مدة الخمول قبل التحول إلى "بعيد" (افتراضي 5 دقائق) */
export const IDLE_TIMEOUT_MS = Math.max(5, Number(process.env.NEXT_PUBLIC_IDLE_TIMEOUT_SECONDS) || 300) * 1000;

/** فترة الـ heartbeat (60 ثانية) */
export const HEARTBEAT_MS = Math.max(5, Number(process.env.NEXT_PUBLIC_HEARTBEAT_SECONDS) || 60) * 1000;

export function siteUrl() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}
