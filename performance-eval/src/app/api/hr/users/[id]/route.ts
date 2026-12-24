import { api, body, optUuid, str, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";

const LEVELS = ["ceo", "director", "section_manager", "employee"];
function level(v: unknown) {
  if (!LEVELS.includes(String(v))) throw new HttpError(400, "المستوى غير صالح");
  return String(v);
}

export const PATCH = api<{ id: string }>(async ({ db, req, params }) => {
  const id = uuid(params.id);
  const b = await body<Record<string, unknown>>(req);
  const { rowCount } = await db.query(
    `update pe.users set email = $2, full_name = $3, level = $4, department_id = $5, manager_id = $6,
            job_title = $7, employee_no = $8, is_active = $9, is_hr = $10,
            -- صلاحية البنود: تتغير فقط إذا أُرسلت (وقاعدة البيانات تسمح فقط لصاحبها بمنحها)
            can_manage_criteria = coalesce($11, can_manage_criteria) where id = $1`,
    [
      id, str(b.email, "البريد", { max: 200 }), str(b.full_name, "الاسم", { max: 120 }), level(b.level),
      optUuid(b.department_id, "القسم"), optUuid(b.manager_id, "المدير"),
      str(b.job_title, "المسمى", { max: 120, optional: true }), str(b.employee_no, "الرقم الوظيفي", { max: 40, optional: true }),
      b.is_active !== false, b.is_hr === true,
      typeof b.can_manage_criteria === "boolean" ? b.can_manage_criteria : null,
    ],
  );
  if (!rowCount) throw new HttpError(403, "غير مصرح");
  return { ok: true };
}, { need: "hr" });
