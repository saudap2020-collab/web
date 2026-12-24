import type { Metadata } from "next";
import { pageQuery } from "@/lib/session";
import { listDepartments } from "@/lib/queries";
import { UsersManager, type UserRow } from "./users-manager";
import { DepartmentsManager } from "./departments-manager";

export const metadata: Metadata = { title: "المستخدمون والأقسام" };

export default async function UsersPage() {
  const d = await pageQuery(async (db, me) => {
    const { rows } = await db.query(
      `select u.id, u.email, u.full_name, u.level, u.is_hr, u.can_manage_criteria, u.department_id, u.manager_id, m.full_name manager_name,
              d.name department, u.job_title, u.employee_no, u.is_active,
              (select count(*)::int from pe.users r where r.manager_id = u.id) reports
         from pe.users u left join pe.departments d on d.id = u.department_id left join pe.users m on m.id = u.manager_id
        order by pe.level_rank(u.level) desc, u.full_name`);
    const deps = await db.query(`select d.id, d.name, (select count(*)::int from pe.users u where u.department_id = d.id) members from pe.departments d order by d.name`);
    return { me, users: rows as UserRow[], departments: await listDepartments(db), depStats: deps.rows };
  }, "hr");
  return (
    <div className="space-y-8">
      <UsersManager users={d.users} departments={d.departments} meId={d.me.id} canGrantCriteria={d.me.can_manage_criteria} />
      <DepartmentsManager departments={d.depStats} />
    </div>
  );
}
