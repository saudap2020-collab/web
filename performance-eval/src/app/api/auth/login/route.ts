import { NextResponse, type NextRequest } from "next/server";
import { anonymous } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/session";

const REASONS: Record<string, string> = {
  invalid: "البريد أو كلمة المرور غير صحيحة",
  locked: "تم إيقاف الحساب مؤقتاً بعد محاولات فاشلة متكررة. حاول بعد 15 دقيقة",
  disabled: "الحساب معطّل، تواصل مع الموارد البشرية",
};

export async function POST(req: NextRequest) {
  try {
    return await login(req);
  } catch (e) {
    console.error("login: unexpected error", e);
    return NextResponse.json({ error: dbSetupError(e) }, { status: 503 });
  }
}

async function login(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) {
    return NextResponse.json({ error: "طلب من مصدر غير موثوق" }, { status: 403 });
  }
  const b = await req.json().catch(() => null);
  const email = typeof b?.email === "string" ? b.email.slice(0, 200) : "";
  const password = typeof b?.password === "string" ? b.password.slice(0, 200) : "";
  if (!email || !password) return NextResponse.json({ error: REASONS.invalid }, { status: 400 });

  let out: { ok: boolean; token?: string; reason?: string };
  try {
    out = await anonymous(async (db) => {
      const { rows } = await db.query(`select pe.login($1, $2, $3) r`, [email, password, req.headers.get("user-agent")]);
      return rows[0].r as { ok: boolean; token?: string; reason?: string };
    });
  } catch (e) {
    console.error("login: database error", e);
    return NextResponse.json({ error: dbSetupError(e) }, { status: 503 });
  }
  if (!out.ok || !out.token) {
    return NextResponse.json({ error: REASONS[out.reason ?? "invalid"] ?? REASONS.invalid }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, out.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1",
    sameSite: "lax",
    path: "/",
    maxAge: 12 * 60 * 60,
  });
  return res;
}

/** رسالة توضح سبب فشل الاتصال بقاعدة البيانات (بدون كشف أي بيانات سرية) */
function dbSetupError(e: unknown): string {
  const err = e as { code?: string; message?: string };
  const msg = err?.message ?? "";
  if (/DATABASE_URL/.test(msg)) return "إعداد ناقص: متغير DATABASE_URL غير موجود في Vercel";
  if (err?.code === "28P01" || /password authentication failed/i.test(msg)) return "خطأ في الإعداد: كلمة مرور pe_app في DATABASE_URL غير صحيحة";
  if (/tenant or user not found/i.test(msg)) return "خطأ في الإعداد: اسم المستخدم في DATABASE_URL لازم يكون pe_app.<رمز المشروع>";
  if (err?.code === "28000" || /not permitted to log in/i.test(msg)) return "خطأ في الإعداد: شغّل alter role pe_app with login password في Supabase";
  if (err?.code === "3F000" || err?.code === "42883" || err?.code === "42P01") return "خطأ في الإعداد: لم يتم تشغيل ملف setup.sql في Supabase";
  if (/timeout|terminated/i.test(msg)) return "انتهت مهلة الاتصال بقاعدة البيانات: تأكد أن مشروع Supabase غير متوقف (Paused) وأن DATABASE_URL على منفذ 6543";
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|getaddrinfo/i.test(msg)) return "تعذر الوصول لقاعدة البيانات: تأكد من عنوان السيرفر في DATABASE_URL";
  if (/Invalid URL|invalid connection/i.test(msg)) return "خطأ في الإعداد: صيغة DATABASE_URL غير صحيحة (تأكد من عدم وجود مسافات أو رموز خاصة في كلمة المرور)";
  return `تعذر الاتصال بقاعدة البيانات (${err?.code ?? "خطأ غير معروف"})`;
}
