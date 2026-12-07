import { api, body, num } from "@/lib/api";

export const PUT = api(async ({ db, req }) => {
  const b = await body<{ idle_timeout_minutes?: number }>(req);
  const v = Math.trunc(num(b.idle_timeout_minutes, "مدة الخمول", 5, 240));
  await db.query(`update pe.settings set value = $1 where key = 'idle_timeout_minutes'`, [String(v)]);
  return { ok: true };
}, { roles: ["hr"] });
