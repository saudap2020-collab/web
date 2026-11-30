import { NextResponse } from "next/server";
import { SUPABASE_ANON_KEY, SUPABASE_URL, APP_TIMEZONE } from "@/lib/env";

/**
 * فحص الإعدادات بدون كشف أي قيمة سرية:
 * يتأكد من وجود المتغيرات، ونوع المفتاح العام، وأن Supabase يرد.
 */
export const dynamic = "force-dynamic";

function keyRole(key: string): string {
  if (!key) return "missing";
  if (key.startsWith("sb_publishable_")) return "publishable";
  if (key.startsWith("sb_secret_")) return "secret (خطأ: هذا مفتاح سري!)";
  try {
    const payload = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
    return String(payload.role ?? "unknown");
  } catch {
    return "invalid format";
  }
}

export async function GET() {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  const checks: Record<string, unknown> = {
    supabase_url_set: !!raw,
    supabase_url_host: SUPABASE_URL ? new URL(SUPABASE_URL).host : null,
    supabase_url_had_extra_path: raw.trim().replace(/\/+$/, "") !== SUPABASE_URL,
    anon_key_role: keyRole(SUPABASE_ANON_KEY),
    service_key_set: !!service,
    service_key_role: service ? keyRole(service) : "missing",
    timezone: APP_TIMEZONE,
  };

  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_ANON_KEY },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    checks.auth_reachable = r.ok;
    checks.auth_status = r.status;
    if (r.ok) {
      const s = await r.json();
      checks.email_signup_enabled = !!s?.external?.email;
      checks.email_confirm_required = !s?.mailer_autoconfirm;
    } else {
      checks.auth_error = (await r.text()).slice(0, 200);
    }
  } catch (e) {
    checks.auth_reachable = false;
    checks.auth_error = e instanceof Error ? e.message : String(e);
  }

  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/team_directory?select=id&limit=1`, {
      headers: { apikey: SUPABASE_ANON_KEY },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    // بدون تسجيل دخول المتوقع: 401 أو 200 بقائمة فاضية — 404 يعني الـ migrations ما انطبقت
    checks.database_status = r.status;
    checks.migrations_applied = r.status !== 404;
  } catch (e) {
    checks.database_error = e instanceof Error ? e.message : String(e);
  }

  const ok =
    checks.auth_reachable === true &&
    checks.anon_key_role !== "missing" &&
    !String(checks.anon_key_role).startsWith("secret") &&
    checks.anon_key_role !== "service_role" &&
    checks.service_key_set === true &&
    checks.migrations_applied === true;

  return NextResponse.json({ ok, ...checks }, { headers: { "Cache-Control": "no-store" } });
}
