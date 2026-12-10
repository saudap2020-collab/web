import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { PoolClient } from "pg";
import { HttpError, withSession, type Me, type Role } from "./db";
import { SESSION_COOKIE } from "./session";

type Handler<C> = (ctx: { db: PoolClient; me: Me; req: NextRequest; params: C }) => Promise<Response | unknown>;

/**
 * غلاف لكل نقاط الـ API: جلسة + دور + تحويل الأخطاء لرموز HTTP (401/403/400/409).
 * أي بيانات خارج الصلاحية ترجع 403 (سواء موجودة أو لا، حتى لا نكشف وجودها).
 */
export function api<C = Record<string, string>>(handler: Handler<C>, opts: { roles?: Role[] } = {}) {
  return async (req: NextRequest, ctx: { params: Promise<C> }) => {
    try {
      if (req.method !== "GET" && !sameOrigin(req)) throw new HttpError(403, "طلب من مصدر غير موثوق");
      const params = (await ctx?.params) ?? ({} as C);
      const token = req.cookies.get(SESSION_COOKIE)?.value;
      const out = await withSession(token, async (db, me) => {
        if (opts.roles && !opts.roles.includes(me.role)) throw new HttpError(403, "غير مصرح لك بهذا الإجراء");
        return handler({ db, me, req, params });
      });
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error(e);
      return NextResponse.json({ error: "حدث خطأ غير متوقع" }, { status: 500 });
    }
  };
}

/** حماية CSRF: الطلبات المعدِّلة لازم تجي من نفس الموقع */
function sameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") !== "cross-site";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function body<T>(req: NextRequest): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "بيانات غير صالحة");
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function uuid(v: unknown, label = "المعرّف"): string {
  if (typeof v !== "string" || !UUID.test(v)) throw new HttpError(400, `${label} غير صالح`);
  return v;
}
export function optUuid(v: unknown, label?: string): string | null {
  return v === null || v === undefined || v === "" ? null : uuid(v, label);
}
export function str(v: unknown, label: string, { max = 500, optional = false } = {}): string | null {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) {
    if (optional) return null;
    throw new HttpError(400, `${label} مطلوب`);
  }
  if (typeof v !== "string" || v.length > max) throw new HttpError(400, `${label} غير صالح`);
  return v.trim();
}
export function num(v: unknown, label: string, min: number, max: number): number {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${label} غير صالح`);
  return n;
}
