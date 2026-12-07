"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { KeyRound, Pencil, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { selectClass } from "@/components/filters";
import { ROLE_LABEL, type Role } from "@/lib/labels";
import { send } from "@/lib/client";

export type UserRow = {
  id: string; email: string; full_name: string; role: Role; department_id: string | null; department: string | null;
  manager_id: string | null; manager_name: string | null; job_title: string | null; employee_no: string | null; is_active: boolean; reports: number;
};

const EMPTY = { id: "", email: "", full_name: "", role: "employee" as Role, department_id: "", manager_id: "", job_title: "", employee_no: "", is_active: true, password: "" };

export function UsersManager({ users, departments, meId }: { users: UserRow[]; departments: { id: string; name: string }[]; meId: string }) {
  const router = useRouter();
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [q, setQ] = useState("");
  const [pending, setPending] = useState(false);
  const managers = users.filter((u) => u.role === "manager" && u.is_active);
  const shown = users.filter((u) => !q || u.full_name.includes(q) || u.email.includes(q.toLowerCase()) || (u.employee_no ?? "").includes(q));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setPending(true);
    const payload = { ...form, department_id: form.department_id || null, manager_id: form.role === "hr" ? null : form.manager_id || null };
    const ok = form.id ? await send(`/api/hr/users/${form.id}`, "PATCH", payload) : await send("/api/hr/users", "POST", payload);
    setPending(false);
    if (!ok) return;
    toast.success(form.id ? "تم حفظ التعديلات" : "تمت إضافة المستخدم");
    setForm(null);
    router.refresh();
  }

  async function resetPassword(u: UserRow) {
    const pw = prompt(`كلمة مرور جديدة لـ ${u.full_name} (8 خانات على الأقل، حروف وأرقام):`);
    if (!pw) return;
    if (await send(`/api/hr/users/${u.id}/password`, "POST", { password: pw })) toast.success("تم تعيين كلمة المرور وإنهاء جلساته");
  }

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => f && { ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">المستخدمون</h1>
          <p className="text-sm text-muted-foreground">إضافة الحسابات وتحديد الدور وربط كل موظف بمديره المباشر.</p>
        </div>
        <div className="flex gap-2">
          <Input placeholder="بحث بالاسم أو البريد" value={q} onChange={(e) => setQ(e.target.value)} className="w-full sm:w-56" />
          <Button onClick={() => setForm({ ...EMPTY })}><UserPlus /> إضافة</Button>
        </div>
      </div>

      {form && (
        <Card className="border-primary/40">
          <CardHeader><CardTitle>{form.id ? `تعديل: ${form.full_name}` : "مستخدم جديد"}</CardTitle></CardHeader>
          <CardContent className="pb-5">
            <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="الاسم الكامل"><Input required value={form.full_name} onChange={set("full_name")} /></Field>
              <Field label="البريد الإلكتروني"><Input required type="email" dir="ltr" value={form.email} onChange={set("email")} /></Field>
              <Field label="الدور">
                <select className={selectClass + " sm:w-full"} value={form.role} onChange={set("role")} disabled={form.id === meId}>
                  {(["employee", "manager", "hr"] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select>
              </Field>
              <Field label="القسم">
                <select className={selectClass + " sm:w-full"} value={form.department_id} onChange={set("department_id")}>
                  <option value="">— بدون —</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </Field>
              {form.role !== "hr" && (
                <Field label="المدير المباشر">
                  <select className={selectClass + " sm:w-full"} value={form.manager_id} onChange={set("manager_id")}>
                    <option value="">— بدون —</option>
                    {managers.filter((m) => m.id !== form.id).map((m) => <option key={m.id} value={m.id}>{m.full_name}</option>)}
                  </select>
                </Field>
              )}
              <Field label="المسمى الوظيفي"><Input value={form.job_title} onChange={set("job_title")} /></Field>
              <Field label="الرقم الوظيفي"><Input dir="ltr" value={form.employee_no} onChange={set("employee_no")} /></Field>
              {!form.id && <Field label="كلمة المرور المبدئية"><Input required type="text" dir="ltr" minLength={8} value={form.password} onChange={set("password")} /></Field>}
              {form.id && (
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <input type="checkbox" checked={form.is_active} onChange={set("is_active")} disabled={form.id === meId} /> الحساب مفعّل
                </label>
              )}
              <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
                <Button type="submit" disabled={pending}>{pending ? "…" : "حفظ"}</Button>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>إلغاء</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="px-0 sm:px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>الاسم</TableHead>
                <TableHead>الدور</TableHead>
                <TableHead className="hidden md:table-cell">القسم</TableHead>
                <TableHead>المدير المباشر</TableHead>
                <TableHead className="hidden lg:table-cell">الحالة</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((u) => (
                <TableRow key={u.id} className={u.is_active ? "" : "opacity-55"}>
                  <TableCell>
                    <span className="font-medium">{u.full_name}</span>
                    <span className="block text-xs text-muted-foreground" dir="ltr">{u.email}</span>
                  </TableCell>
                  <TableCell>{ROLE_LABEL[u.role]}{u.role === "manager" && <span className="block text-xs text-muted-foreground">{u.reports} موظف</span>}</TableCell>
                  <TableCell className="hidden md:table-cell">{u.department ?? "—"}</TableCell>
                  <TableCell>{u.manager_name ?? "—"}</TableCell>
                  <TableCell className="hidden lg:table-cell">{u.is_active ? "مفعّل" : "معطّل"}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Button size="icon" variant="ghost" aria-label="تعديل" onClick={() => setForm({ ...EMPTY, ...u, department_id: u.department_id ?? "", manager_id: u.manager_id ?? "", job_title: u.job_title ?? "", employee_no: u.employee_no ?? "", password: "" })}><Pencil /></Button>
                    <Button size="icon" variant="ghost" aria-label="إعادة تعيين كلمة المرور" onClick={() => resetPassword(u)}><KeyRound /></Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1"><Label>{label}</Label>{children}</div>;
}
