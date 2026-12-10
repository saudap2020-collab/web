import "server-only";
import type { PoolClient } from "pg";
import { HttpError, type Me } from "./db";
import { TYPE_FOR_ROLE, type EvalType, type ScaleRow } from "./labels";

// pg يرجع numeric كنص — نحوله لأرقام
export const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

export type Cycle = {
  id: string; name: string; kind: string; start_date: string; end_date: string;
  status: "draft" | "open" | "closed"; manager_weight: number; hr_weight: number; is_open: boolean;
};

export async function listCycles(db: PoolClient): Promise<Cycle[]> {
  const { rows } = await db.query(
    `select id, name, kind, to_char(start_date, 'YYYY-MM-DD') start_date, to_char(end_date, 'YYYY-MM-DD') end_date,
            status, manager_weight, hr_weight, pe.cycle_is_open(id) is_open
       from pe.cycles order by start_date desc, created_at desc`,
  );
  return rows.map((r) => ({ ...r, manager_weight: Number(r.manager_weight), hr_weight: Number(r.hr_weight) }));
}

/** الدورة المختارة: من الرابط، وإلا أول دورة مفتوحة، وإلا الأحدث */
export function pickCycle(cycles: Cycle[], id?: string | null): Cycle | undefined {
  return cycles.find((c) => c.id === id) ?? cycles.find((c) => c.is_open) ?? cycles[0];
}

export async function getScale(db: PoolClient): Promise<ScaleRow[]> {
  const { rows } = await db.query(`select min_score, label, description from pe.rating_scale order by min_score desc`);
  return rows.map((r) => ({ ...r, min_score: Number(r.min_score) }));
}

export type Target = {
  id: string; full_name: string; job_title: string | null; employee_no: string | null; department: string | null;
  manager_name: string | null; evaluation_id: string | null; status: "draft" | "submitted" | null;
  score: number | null; answered: number; total: number; updated_at: string | null;
};

/** من عليّ أقيّمهم في الدورة + حالة تقييمي لكل واحد (حسب دوري) */
export async function myTargets(db: PoolClient, me: Me, cycleId: string, filters: { department?: string; manager?: string } = {}): Promise<Target[]> {
  const type = TYPE_FOR_ROLE[me.role];
  const relation =
    me.role === "employee" ? `u.id = pe.my_manager_id() and u.role = 'manager'`
    : me.role === "manager" ? `u.manager_id = $1 and u.role in ('employee','manager')`
    : `u.role in ('employee','manager')`;
  const params: unknown[] = [me.id, cycleId, type];
  let extra = "";
  if (filters.department) { params.push(filters.department); extra += ` and u.department_id = $${params.length}`; }
  if (filters.manager) { params.push(filters.manager); extra += ` and u.manager_id = $${params.length}`; }
  const { rows } = await db.query(
    `select u.id, u.full_name, u.job_title, u.employee_no, d.name department, m.full_name manager_name,
            e.id evaluation_id, e.status, s.score, coalesce(s.answered, 0)::int answered, e.updated_at,
            (select count(*)::int from pe.questions q where q.cycle_id = $2 and q.type = $3 and q.is_active) total
       from pe.users u
       left join pe.departments d on d.id = u.department_id
       left join pe.users m on m.id = u.manager_id
       left join pe.evaluations e on e.evaluatee_id = u.id and e.evaluator_id = $1 and e.cycle_id = $2 and e.type = $3
       left join pe.evaluation_scores s on s.evaluation_id = e.id
      where u.id <> $1 and ((${relation} and u.is_active) or e.id is not null) ${extra}
      order by d.name nulls last, u.full_name`,
    params,
  );
  return rows.map((r) => ({ ...r, score: n(r.score) }));
}

export type EvaluationDetail = {
  id: string; cycle_id: string; cycle_name: string; cycle_open: boolean; type: EvalType; status: "draft" | "submitted";
  evaluator_id: string; evaluator_name: string | null; evaluatee_id: string; evaluatee_name: string | null;
  evaluatee_job: string | null; evaluatee_department: string | null; general_note: string | null;
  submitted_at: string | null; updated_at: string;
  questions: { id: string; text: string; weight: number; score: number | null; note: string | null }[];
};

export async function getEvaluation(db: PoolClient, id: string): Promise<EvaluationDetail> {
  const { rows } = await db.query(
    `select e.id, e.cycle_id, c.name cycle_name, pe.cycle_is_open(e.cycle_id) cycle_open, e.type, e.status,
            e.evaluator_id, ev.full_name evaluator_name, e.evaluatee_id, ee.full_name evaluatee_name,
            ee.job_title evaluatee_job, d.name evaluatee_department, e.general_note, e.submitted_at, e.updated_at
       from pe.evaluations e
       join pe.cycles c on c.id = e.cycle_id
       left join pe.users ev on ev.id = e.evaluator_id
       left join pe.users ee on ee.id = e.evaluatee_id
       left join pe.departments d on d.id = ee.department_id
      where e.id = $1`,
    [id],
  );
  // غير موجود أو خارج الصلاحية (RLS أخفاه) — نفس الرد حتى لا نكشف وجوده
  if (!rows[0]) throw new HttpError(403, "غير مصرح لك بعرض هذا التقييم");
  const ev = rows[0];
  const q = await db.query(
    `select q.id, q.text, q.weight, a.score, a.note
       from pe.questions q
       left join pe.answers a on a.question_id = q.id and a.evaluation_id = $1
      where q.cycle_id = $2 and q.type = $3 and (q.is_active or a.evaluation_id is not null)
      order by q.sort_order, q.created_at`,
    [id, ev.cycle_id, ev.type],
  );
  return { ...ev, questions: q.rows.map((r) => ({ ...r, weight: Number(r.weight), score: n(r.score) })) };
}

export type ResultRow = {
  employee_id: string; full_name: string; employee_no: string | null; job_title: string | null; role: string;
  department_id: string | null; department_name: string | null; manager_id: string | null; manager_name: string | null;
  manager_eval_status: string; manager_score: number | null; hr_eval_status: string; hr_score: number | null;
  final_score: number | null; rating: string | null;
  as_manager_score: number | null; as_manager_submitted: number; as_manager_expected: number;
};

/** النتائج النهائية (HR فقط — قاعدة البيانات ترفض غيرها بـ 42501 → 403) */
export async function hrResults(db: PoolClient, cycleId: string, f: { department?: string | null; manager?: string | null } = {}): Promise<ResultRow[]> {
  const { rows } = await db.query(`select * from pe.hr_cycle_results($1)`, [cycleId]);
  return rows
    .map((r) => ({
      ...r,
      manager_score: n(r.manager_score), hr_score: n(r.hr_score), final_score: n(r.final_score), as_manager_score: n(r.as_manager_score),
    }))
    .filter((r) => (!f.department || r.department_id === f.department) && (!f.manager || r.manager_id === f.manager));
}

export async function listDepartments(db: PoolClient) {
  const { rows } = await db.query<{ id: string; name: string }>(`select id, name from pe.departments order by name`);
  return rows;
}

export async function listManagers(db: PoolClient) {
  const { rows } = await db.query<{ id: string; full_name: string }>(
    `select id, full_name from pe.users where role = 'manager' order by full_name`,
  );
  return rows;
}
