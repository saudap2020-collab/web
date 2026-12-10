import { NextResponse, type NextRequest } from "next/server";

// فحص سريع لوجود كوكي الجلسة فقط؛ التحقق الحقيقي (الصلاحية، الخمول) يتم في قاعدة البيانات مع كل طلب.
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSession = Boolean(req.cookies.get("pe_session")?.value);
  if (pathname === "/login") return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    if (!hasSession && !pathname.startsWith("/api/auth/login")) {
      return NextResponse.json({ error: "انتهت الجلسة، سجّل الدخول من جديد" }, { status: 401 });
    }
    return NextResponse.next();
  }
  if (!hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/|favicon.ico|icon.svg).*)"] };
