import { api, body, optUuid, str, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";

const ROLES = ["employee", "manager", "hr"];

export const PATCH = api<{ id: string }>(async ({ db, req, params }) => {
  const id = uuid(params.id);
  const b = await body<Record<string, unknown>>(req);
  if (!ROLES.includes(String(b.role))) throw new HttpError(400, "الدور غير صالح");
  const { rowCount } = await db.query(
    `update pe.users set email = $2, full_name = $3, role = $4, department_id = $5, manager_id = $6,
            job_title = $7, employee_no = $8, is_active = $9 where id = $1`,
    [
      id, str(b.email, "البريد", { max: 200 }), str(b.full_name, "الاسم", { max: 120 }), b.role,
      optUuid(b.department_id, "القسم"), optUuid(b.manager_id, "المدير"),
      str(b.job_title, "المسمى", { max: 120, optional: true }), str(b.employee_no, "الرقم الوظيفي", { max: 40, optional: true }),
      b.is_active !== false,
    ],
  );
  if (!rowCount) throw new HttpError(403, "غير مصرح");
  return { ok: true };
}, { roles: ["hr"] });
