import type { Metadata } from "next";
import { pageQuery } from "@/lib/session";
import { LEVEL_LABEL, type Level } from "@/lib/labels";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PasswordForm } from "./password-form";

export const metadata: Metadata = { title: "حسابي" };

export default async function Account() {
  const info = await pageQuery(async (db, me) => {
    const { rows } = await db.query(
      `select u.full_name, u.email, u.level, u.is_hr, u.can_manage_criteria, u.job_title, u.employee_no, d.name department, m.full_name manager_name
         from pe.users u left join pe.departments d on d.id = u.department_id left join pe.users m on m.id = u.manager_id
        where u.id = $1`, [me.id]);
    return rows[0];
  });
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-bold">حسابي</h1>
      <Card>
        <CardContent className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 py-4 text-sm">
          <span className="text-muted-foreground">الاسم</span><span>{info.full_name}</span>
          <span className="text-muted-foreground">البريد</span><span dir="ltr" className="text-end">{info.email}</span>
          <span className="text-muted-foreground">المستوى</span><span>{LEVEL_LABEL[info.level as Level]}</span>
          <span className="text-muted-foreground">الصلاحيات</span><span>{[info.is_hr && "الموارد البشرية", info.can_manage_criteria && "تعديل البنود والأوزان"].filter(Boolean).join("، ") || "—"}</span>
          <span className="text-muted-foreground">القسم</span><span>{info.department ?? "—"}</span>
          <span className="text-muted-foreground">المسمى</span><span>{info.job_title ?? "—"}</span>
          <span className="text-muted-foreground">المدير المباشر</span><span>{info.manager_name ?? "—"}</span>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>تغيير كلمة المرور</CardTitle></CardHeader>
        <CardContent className="pb-5"><PasswordForm /></CardContent>
      </Card>
    </div>
  );
}
