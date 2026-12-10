import { api, body, num, str, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";

export const PATCH = api<{ id: string }>(async ({ db, req, params }) => {
  const b = await body<Record<string, unknown>>(req);
  const r = await db.query(
    `update pe.questions set text = $2, weight = $3, sort_order = $4, is_active = $5 where id = $1`,
    [uuid(params.id), str(b.text, "نص السؤال"), num(b.weight, "الوزن", 0.01, 1000), Math.trunc(num(b.sort_order ?? 0, "الترتيب", -1000, 1000)), b.is_active !== false],
  );
  if (!r.rowCount) throw new HttpError(403, "غير مصرح");
  return { ok: true };
}, { roles: ["hr"] });

// الحذف فقط لسؤال بدون إجابات؛ غير ذلك يُعطَّل
export const DELETE = api<{ id: string }>(async ({ db, params }) => {
  const id = uuid(params.id);
  const { rows } = await db.query(`select exists (select 1 from pe.answers where question_id = $1) used`, [id]);
  if (rows[0].used) {
    await db.query(`update pe.questions set is_active = false where id = $1`, [id]);
    return { ok: true, deactivated: true };
  }
  await db.query(`delete from pe.questions where id = $1`, [id]);
  return { ok: true };
}, { roles: ["hr"] });
