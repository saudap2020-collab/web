/** ترجمة رسائل Supabase Auth الشائعة للعربي */
export function translateAuthError(message: string | undefined | null): string {
  const m = (message ?? "").toLowerCase();
  if (!m) return "حدث خطأ غير متوقع";
  if (m.includes("invalid login credentials")) return "الإيميل أو كلمة المرور غير صحيحة";
  if (m.includes("email not confirmed")) return "لازم تأكد إيميلك أولاً من الرابط اللي وصلك";
  if (m.includes("user is banned") || m.includes("banned")) return "هذا الحساب معطّل. تواصل مع المدير";
  if (m.includes("already registered") || m.includes("already been registered") || m.includes("already exists"))
    return "هذا الإيميل مسجّل من قبل";
  if (m.includes("password should be at least") || m.includes("weak password")) return "كلمة المرور ضعيفة أو قصيرة";
  if (m.includes("rate limit") || m.includes("too many")) return "محاولات كثيرة، جرّب بعد شوي";
  if (m.includes("same password") || m.includes("different from the old"))
    return "كلمة المرور الجديدة لازم تختلف عن القديمة";
  if (m.includes("code verifier"))
    return "افتح الرابط في نفس المتصفح اللي طلبته منه، أو اطلب رابط جديد";
  if (m.includes("expired") || m.includes("invalid") && m.includes("token")) return "الرابط منتهي أو غير صالح";
  if (m.includes("unable to validate email") || m.includes("invalid email")) return "صيغة الإيميل غير صحيحة";
  if (m.includes("signups not allowed")) return "التسجيل مقفل حالياً";
  if (m.includes("fetch timeout")) return "الخادم ما رد خلال 15 ثانية. تأكد من رابط ومفتاح Supabase في إعدادات Vercel";
  if (m.includes("fetch")) return "تعذّر الاتصال بالخادم، تأكد من الإنترنت";
  return message ?? "حدث خطأ غير متوقع";
}

/** يمنع إعادة التوجيه لمواقع خارجية عبر ?next= */
export function safeNext(next: string | null | undefined, fallback = "/dashboard"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
