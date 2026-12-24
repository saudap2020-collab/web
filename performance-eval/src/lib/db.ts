import "server-only";
import { Pool, type PoolClient } from "pg";

declare global {
  var __pePool: Pool | undefined;
}

function pool(): Pool {
  if (!globalThis.__pePool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL غير مضبوط");
    globalThis.__pePool = new Pool({
      connectionString,
      max: Number(process.env.DB_POOL_MAX ?? 5),
      connectionTimeoutMillis: 8000,
      ssl: process.env.DB_SSL === "false" || /127\.0\.0\.1|localhost/.test(connectionString) ? undefined : { rejectUnauthorized: false },
    });
  }
  return globalThis.__pePool;
}

export type Level = "ceo" | "director" | "section_manager" | "employee";
export type Me = {
  id: string; full_name: string; email: string; level: Level;
  is_hr: boolean; can_manage_criteria: boolean; manager_id: string | null; reports: number; idle_minutes: number;
};
/** شرط صلاحية: hr = صلاحية الموارد البشرية، criteria = صلاحية البنود والأوزان */
export type Access = "hr" | "criteria";
export function hasAccess(me: Me, need?: Access): boolean {
  if (!need) return true;
  return need === "hr" ? me.is_hr : me.can_manage_criteria;
}

/** خطأ يحمل رمز حالة HTTP */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/**
 * يشغّل fn داخل معاملة باسم المستخدم صاحب رمز الجلسة.
 * الهوية تُضبط في قاعدة البيانات (pe.session) وسياسات RLS تطبّق الصلاحيات.
 */
export async function withSession<T>(token: string | undefined, fn: (db: PoolClient, me: Me) => Promise<T>): Promise<T> {
  if (!token) throw new HttpError(401, "انتهت الجلسة، سجّل الدخول من جديد");
  const client = await pool().connect();
  try {
    await client.query("begin");
    await client.query("select set_config('pe.session', $1, true)", [token]);
    const { rows } = await client.query<Me>("select * from pe.touch_session()");
    const me = rows[0];
    if (!me) {
      await client.query("rollback");
      throw new HttpError(401, "انتهت الجلسة، سجّل الدخول من جديد");
    }
    const result = await fn(client, me);
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw mapDbError(e);
  } finally {
    client.release();
  }
}

/** استعلام بدون جلسة (تسجيل الدخول فقط) */
export async function anonymous<T>(fn: (db: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

export function mapDbError(e: unknown): unknown {
  if (e instanceof HttpError) return e;
  const err = e as { code?: string; message?: string };
  switch (err?.code) {
    case "42501": // insufficient_privilege / RLS
      return new HttpError(403, "غير مصرح لك بهذا الإجراء");
    case "55000":
      return new HttpError(409, err.message ?? "لا يمكن تنفيذ العملية");
    case "22023":
    case "23514":
    case "22P02":
      return new HttpError(400, err.message && /[؀-ۿ]/.test(err.message) ? err.message : "بيانات غير صالحة");
    case "23505":
      return new HttpError(409, "القيمة موجودة مسبقاً");
    case "23503":
      return new HttpError(409, "لا يمكن الحذف لوجود بيانات مرتبطة");
    case "P0002":
      return new HttpError(404, err.message ?? "غير موجود");
  }
  return e;
}
