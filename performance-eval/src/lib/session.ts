import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { forbidden, redirect } from "next/navigation";
import type { PoolClient } from "pg";
import { HttpError, withSession, type Me, type Role } from "./db";

export const SESSION_COOKIE = "pe_session";

export async function sessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

/** للصفحات: يشغّل استعلامات باسم المستخدم، ويحوّل لتسجيل الدخول أو صفحة 403 */
export async function pageQuery<T>(fn: (db: PoolClient, me: Me) => Promise<T>, roles?: Role[]): Promise<T> {
  const token = await sessionToken();
  try {
    return await withSession(token, async (db, me) => {
      if (roles && !roles.includes(me.role)) throw new HttpError(403, "غير مصرح");
      return fn(db, me);
    });
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) redirect("/login?expired=1");
    if (e instanceof HttpError && (e.status === 403 || e.status === 404)) forbidden();
    throw e;
  }
}

export const currentUser = cache(async () => pageQuery(async (_db, me) => me));
