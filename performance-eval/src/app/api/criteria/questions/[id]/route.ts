import { api, body, num, str, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";

const LEVELS = ["ceo", "director", "section_manager", "employee"];
/** مستوى البند: فارغ = لكل المستويات */
function targetLevel(v: unknown) {
  if (v === null || v === undefined || v === "") return null;
  if (!LEVELS.includes(String(v))) throw new HttpError(400, "المستوى غير صالح");
  return String(v);
}

export const PATCH = api<{ id: string }>(async ({ db, req, params }) => {
  const b = await body<Record<string, unknown>>(req);
  const r = await db.query(
    `update pe.questions set text = $2, weight = $3, sort_order = $4, is_active = $5, target_level = $6 where id = $1`,
    [uuid(params.id), str(b.text, "نص السؤال"), num(b.weight, "الوزن", 0.01, 1000), Math.trunc(num(b.sort_order ?? 0, "الترتيب", -1000, 1000)), b.is_active !== false, targetLevel(b.target_level)],
  );
  if (!r.rowCount) throw new HttpError(403, "غير مصرح");
  return { ok: true };
}, { need: "criteria" });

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
}, { need: "criteria" });
