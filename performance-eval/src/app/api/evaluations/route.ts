import { api, body, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";
import { EVAL_TYPES, type EvalType } from "@/lib/labels";

// قائمة تقييماتي أنا (كمقيِّم) — لا تشمل أبداً التقييمات المكتوبة عني
export const GET = api(async ({ db, me }) => {
  const { rows } = await db.query(
    `select e.id, e.cycle_id, c.name cycle_name, e.type, e.status, e.evaluatee_id, u.full_name evaluatee_name,
            s.score, e.updated_at, e.submitted_at
       from pe.evaluations e join pe.cycles c on c.id = e.cycle_id
       left join pe.users u on u.id = e.evaluatee_id
       left join pe.evaluation_scores s on s.evaluation_id = e.id
      where e.evaluator_id = $1 order by c.start_date desc, u.full_name`,
    [me.id],
  );
  return { evaluations: rows };
});

// بدء تقييم (أو إرجاع المسودة الموجودة). نوع التقييم يحدده المستخدم،
// وقاعدة البيانات (RLS + Trigger) ترفض أي علاقة غير مسموحة → 403
export const POST = api(async ({ db, me, req }) => {
  const b = await body<{ cycleId?: string; evaluateeId?: string; type?: string }>(req);
  if (!EVAL_TYPES.includes(b.type as EvalType)) throw new HttpError(400, "نوع التقييم غير صالح");
  const type = b.type as EvalType;
  const cycleId = uuid(b.cycleId, "الدورة");
  const evaluateeId = uuid(b.evaluateeId, "الموظف");
  const existing = await db.query(
    `select id from pe.evaluations where cycle_id = $1 and type = $2 and evaluator_id = $3 and evaluatee_id = $4`,
    [cycleId, type, me.id, evaluateeId],
  );
  if (existing.rows[0]) return { id: existing.rows[0].id };
  const { rows } = await db.query(
    `insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id) values ($1, $2, $3, $4) returning id`,
    [cycleId, type, me.id, evaluateeId],
  );
  return { id: rows[0].id };
});
