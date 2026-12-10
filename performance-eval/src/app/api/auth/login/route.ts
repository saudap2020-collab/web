import { NextResponse, type NextRequest } from "next/server";
import { anonymous } from "@/lib/db";
import { SESSION_COOKIE } from "@/lib/session";

const REASONS: Record<string, string> = {
  invalid: "البريد أو كلمة المرور غير صحيحة",
  locked: "تم إيقاف الحساب مؤقتاً بعد محاولات فاشلة متكررة. حاول بعد 15 دقيقة",
  disabled: "الحساب معطّل، تواصل مع الموارد البشرية",
};

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) {
    return NextResponse.json({ error: "طلب من مصدر غير موثوق" }, { status: 403 });
  }
  const b = await req.json().catch(() => null);
  const email = typeof b?.email === "string" ? b.email.slice(0, 200) : "";
  const password = typeof b?.password === "string" ? b.password.slice(0, 200) : "";
  if (!email || !password) return NextResponse.json({ error: REASONS.invalid }, { status: 400 });

  const out = await anonymous(async (db) => {
    const { rows } = await db.query(`select pe.login($1, $2, $3) r`, [email, password, req.headers.get("user-agent")]);
    return rows[0].r as { ok: boolean; token?: string; reason?: string };
  });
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
