import { api, body, num, str, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";
import { EVAL_TYPES, type EvalType } from "@/lib/labels";

export const POST = api<{ id: string }>(async ({ db, req, params }) => {
  const b = await body<Record<string, unknown>>(req);
  if (!EVAL_TYPES.includes(b.type as EvalType)) throw new HttpError(400, "نوع السؤال غير صالح");
  const { rows } = await db.query(
    `insert into pe.questions (cycle_id, type, text, weight, sort_order)
     values ($1, $2, $3, $4, coalesce((select max(sort_order) + 1 from pe.questions where cycle_id = $1 and type = $2), 1))
     returning id`,
    [uuid(params.id), b.type, str(b.text, "نص السؤال"), num(b.weight, "الوزن", 0.01, 1000)],
  );
  return { id: rows[0].id };
}, { roles: ["hr"] });
