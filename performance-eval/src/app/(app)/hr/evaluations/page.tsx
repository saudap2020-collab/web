import type { Metadata } from "next";
import Link from "next/link";
import { pageQuery } from "@/lib/session";
import { listCycles, listDepartments, listManagers, n, pickCycle } from "@/lib/queries";
import { EVAL_TYPES, TYPE_LABEL, TYPE_SHORT, fmt, fmtDateTime, type EvalType } from "@/lib/labels";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ParamSelect } from "@/components/filters";
import { StatusBadge } from "@/components/status-badge";

export const metadata: Metadata = { title: "جميع التقييمات" };

type SP = Promise<{ cycle?: string; type?: string; status?: string; department?: string; manager?: string }>;

export default async function AllEvaluations({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await pageQuery(async (db) => {
    const cycles = await listCycles(db);
    const cycle = pickCycle(cycles, sp.cycle);
    const params: unknown[] = [cycle?.id ?? null];
    let where = "e.cycle_id = $1";
    if (sp.type && EVAL_TYPES.includes(sp.type as EvalType)) { params.push(sp.type); where += ` and e.type = $${params.length}`; }
    if (sp.status === "draft" || sp.status === "submitted") { params.push(sp.status); where += ` and e.status = $${params.length}`; }
    if (sp.department && /^[0-9a-f-]{36}$/i.test(sp.department)) { params.push(sp.department); where += ` and ee.department_id = $${params.length}`; }
    if (sp.manager && /^[0-9a-f-]{36}$/i.test(sp.manager)) { params.push(sp.manager); where += ` and (ee.manager_id = $${params.length} or ee.id = $${params.length})`; }
    const { rows } = await db.query(
      `select e.id, e.type, e.status, ev.full_name evaluator, ee.full_name evaluatee, dp.name department, s.score, e.updated_at
         from pe.evaluations e
         join pe.users ev on ev.id = e.evaluator_id join pe.users ee on ee.id = e.evaluatee_id
         left join pe.departments dp on dp.id = ee.department_id
         left join pe.evaluation_scores s on s.evaluation_id = e.id
        where ${where} order by e.updated_at desc limit 1000`, params);
    return { cycles, cycle, rows, departments: await listDepartments(db), managers: await listManagers(db) };
  }, ["hr"]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">جميع التقييمات</h1>
        <p className="text-sm text-muted-foreground">تقييمات المدراء والموظفين والموارد البشرية في النظام.</p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <ParamSelect name="cycle" label="الدورة" value={d.cycle?.id ?? ""} options={d.cycles.map((c) => ({ value: c.id, label: c.name }))} />
        <ParamSelect name="type" label="النوع" value={sp.type ?? ""} allLabel="كل الأنواع" options={EVAL_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))} />
        <ParamSelect name="status" label="الحالة" value={sp.status ?? ""} allLabel="الكل" options={[{ value: "submitted", label: "مكتمل" }, { value: "draft", label: "مسودة" }]} />
        <ParamSelect name="department" label="القسم" value={sp.department ?? ""} allLabel="كل الأقسام" options={d.departments.map((x) => ({ value: x.id, label: x.name }))} />
        <ParamSelect name="manager" label="المدير" value={sp.manager ?? ""} allLabel="كل المدراء" options={d.managers.map((x) => ({ value: x.id, label: x.full_name }))} />
      </div>
      <Card>
        <CardContent className="px-0 sm:px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>المُقيَّم</TableHead>
                <TableHead>النوع</TableHead>
                <TableHead>المقيِّم</TableHead>
                <TableHead>الحالة</TableHead>
                <TableHead>الدرجة</TableHead>
                <TableHead className="hidden md:table-cell">آخر تحديث</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.rows.length === 0 && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">لا توجد تقييمات</TableCell></TableRow>}
              {d.rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/evaluations/${r.id}`} className="font-medium text-primary hover:underline">{r.evaluatee}</Link>
                    <span className="block text-xs text-muted-foreground">{r.department}</span>
                  </TableCell>
                  <TableCell className="text-xs">{TYPE_SHORT[r.type as EvalType]}</TableCell>
                  <TableCell>{r.evaluator}</TableCell>
                  <TableCell><StatusBadge status={r.status} /></TableCell>
                  <TableCell className="ltr-nums">{fmt(n(r.score))}</TableCell>
                  <TableCell className="ltr-nums hidden text-muted-foreground md:table-cell">{fmtDateTime(r.updated_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
