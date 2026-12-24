import { api, body, optUuid, str } from "@/lib/api";
import { HttpError } from "@/lib/db";

const LEVELS = ["ceo", "director", "section_manager", "employee"];
function level(v: unknown) {
  if (!LEVELS.includes(String(v))) throw new HttpError(400, "المستوى غير صالح");
  return String(v);
}

export const GET = api(async ({ db }) => {
  const { rows } = await db.query(
    `select u.id, u.email, u.full_name, u.level, u.is_hr, u.can_manage_criteria, u.department_id, d.name department, u.manager_id, m.full_name manager_name,
            u.job_title, u.employee_no, u.is_active
       from pe.users u left join pe.departments d on d.id = u.department_id left join pe.users m on m.id = u.manager_id
      order by pe.level_rank(u.level) desc, u.full_name`,
  );
  return { users: rows };
}, { need: "hr" });

export const POST = api(async ({ db, req }) => {
  const b = await body<Record<string, unknown>>(req);
  const { rows } = await db.query(
    `select pe.hr_create_user($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) id`,
    [
      str(b.email, "البريد", { max: 200 }), str(b.full_name, "الاسم", { max: 120 }), level(b.level), b.is_hr === true, b.can_manage_criteria === true,
      optUuid(b.department_id, "القسم"), optUuid(b.manager_id, "المدير"),
      str(b.job_title, "المسمى", { max: 120, optional: true }), str(b.employee_no, "الرقم الوظيفي", { max: 40, optional: true }),
      str(b.password, "كلمة المرور", { max: 200 }),
    ],
  );
  return { id: rows[0].id };
}, { need: "hr" });
