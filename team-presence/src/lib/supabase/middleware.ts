import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/env";

/** صفحات متاحة بدون تسجيل دخول */
const PUBLIC_PREFIXES = ["/login", "/signup", "/forgot-password", "/auth", "/privacy", "/api/cron", "/api/health"];
/** صفحات الدخول: المستخدم المسجّل يتحوّل منها للوحة */
const GUEST_ONLY = ["/login", "/signup", "/forgot-password"];
/** صفحات مسموحة لحساب بانتظار الموافقة أو معطّل */
const LIMBO_ALLOWED = ["/pending", "/disabled", "/reset-password"];

const matches = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(p + "/"));

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // مهم: getUser يتحقق من التوكن مع سيرفر Supabase (وليس فقط من الكوكي)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;

  const redirect = (to: string, withNext = false) => {
    const url = request.nextUrl.clone();
    url.pathname = to;
    url.search = "";
    if (withNext && path !== "/") url.searchParams.set("next", path + request.nextUrl.search);
    const res = NextResponse.redirect(url);
    // انقل الكوكيز المحدّثة (تجديد التوكن) للرد
    response.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  };

  if (!user) {
    if (matches(path, PUBLIC_PREFIXES)) return response;
    return redirect("/login", true);
  }

  if (matches(path, PUBLIC_PREFIXES) && !matches(path, GUEST_ONLY)) return response;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, status")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    // خطأ في قاعدة البيانات (مثلاً صلاحيات ناقصة) — لا نطلّع المستخدم بصمت
    if (matches(path, GUEST_ONLY)) return response;
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("error", `تعذّر قراءة الحساب من قاعدة البيانات: ${profileError.message}`);
    return NextResponse.redirect(url);
  }

  if (!profile) {
    // الحساب محذوف
    await supabase.auth.signOut();
    return redirect("/login");
  }

  if (profile.status === "pending") {
    return matches(path, LIMBO_ALLOWED) ? response : redirect("/pending");
  }
  if (profile.status === "disabled") {
    return matches(path, LIMBO_ALLOWED) ? response : redirect("/disabled");
  }

  // حساب نشط
  if (matches(path, GUEST_ONLY) || path === "/pending" || path === "/disabled" || path === "/") {
    return redirect("/dashboard");
  }

  if (matches(path, ["/admin"]) && profile.role !== "admin") {
    return redirect("/dashboard");
  }

  return response;
}
