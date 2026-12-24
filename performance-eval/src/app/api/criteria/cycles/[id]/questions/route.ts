import { api, body, num, str, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";
import { EVAL_TYPES, type EvalType } from "@/lib/labels";

const LEVELS = ["ceo", "director", "section_manager", "employee"];
/** مستوى البند: فارغ = لكل المستويات */
function targetLevel(v: unknown) {
  if (v === null || v === undefined || v === "") return null;
  if (!LEVELS.includes(String(v))) throw new HttpError(400, "المستوى غير صالح");
  return String(v);
}

export const POST = api<{ id: string }>(async ({ db, req, params }) => {
  const b = await body<Record<string, unknown>>(req);
  if (!EVAL_TYPES.includes(b.type as EvalType)) throw new HttpError(400, "نوع السؤال غير صالح");
  const { rows } = await db.query(
    `insert into pe.questions (cycle_id, type, text, weight, target_level, sort_order)
     values ($1, $2, $3, $4, $5, coalesce((select max(sort_order) + 1 from pe.questions where cycle_id = $1 and type = $2), 1))
     returning id`,
    [uuid(params.id), b.type, str(b.text, "نص السؤال"), num(b.weight, "الوزن", 0.01, 1000), targetLevel(b.target_level)],
  );
  return { id: rows[0].id };
}, { need: "criteria" });
