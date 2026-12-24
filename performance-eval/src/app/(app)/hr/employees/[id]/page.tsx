import type { Metadata } from "next";
import Link from "next/link";
import { pageQuery } from "@/lib/session";
import { HttpError } from "@/lib/db";
import { getScale, hrResults, listCycles, n, pickCycle } from "@/lib/queries";
import { LEVEL_LABEL, TYPE_LABEL, fmt, fmtDateTime, ratingFor, type EvalType, type Level } from "@/lib/labels";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { ParamSelect } from "@/components/filters";

export const metadata: Metadata = { title: "ملف الموظف" };

export default async function EmployeeFile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ cycle?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const d = await pageQuery(async (db) => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(403, "غير مصرح");
    const u = await db.query(
      `select u.full_name, u.email, u.level, u.job_title, u.employee_no, d.name department, m.full_name manager_name
         from pe.users u left join pe.departments d on d.id = u.department_id left join pe.users m on m.id = u.manager_id where u.id = $1`, [id]);
    if (!u.rows[0]) throw new HttpError(403, "غير مصرح");
    const cycles = await listCycles(db);
    const cycle = pickCycle(cycles, sp.cycle);
    const evals = cycle ? (await db.query(
      `select e.id, e.type, e.status, ev.full_name evaluator, s.score, e.submitted_at, e.updated_at
         from pe.evaluations e left join pe.users ev on ev.id = e.evaluator_id left join pe.evaluation_scores s on s.evaluation_id = e.id
        where e.cycle_id = $1 and e.evaluatee_id = $2 order by e.type, ev.full_name`, [cycle.id, id])).rows : [];
    const result = cycle ? (await hrResults(db, cycle.id)).find((r) => r.employee_id === id) : undefined;
    return { user: u.rows[0], cycles, cycle, evals, result, scale: await getScale(db) };
  }, "hr");

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link href={`/hr/reports?cycle=${d.cycle?.id ?? ""}`} className="text-sm text-muted-foreground hover:underline">→ النتائج</Link>
          <h1 className="text-2xl font-bold">{d.user.full_name}</h1>
          <p className="text-sm text-muted-foreground">{[LEVEL_LABEL[d.user.level as Level], d.user.job_title, d.user.department, d.user.manager_name && `المدير: ${d.user.manager_name}`, d.user.employee_no].filter(Boolean).join(" · ")}</p>
        </div>
        <ParamSelect name="cycle" label="الدورة" value={d.cycle?.id ?? ""} options={d.cycles.map((c) => ({ value: c.id, label: c.name }))} />
      </div>

      {d.result && d.cycle && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Box label="تقييم المدير (من 100)" value={fmt(d.result.manager_score)} sub={`× ${d.cycle.manager_weight}%`} />
          <Box label="تقييم HR (من 100)" value={fmt(d.result.hr_score)} sub={`× ${d.cycle.hr_weight}%`} />
          <Box label="النتيجة النهائية" value={fmt(d.result.final_score)} sub={d.result.rating ?? "غير مكتمل"} strong />
          {d.result.as_manager_expected + d.result.as_manager_submitted > 0 && <Box label="تقييم موظفيه له" value={fmt(d.result.as_manager_score)} sub={ratingFor(d.result.as_manager_score, d.scale) ?? `${d.result.as_manager_submitted} تقييم`} />}
        </div>
      )}

      <Card>
        <CardHeader><CardTitle>التقييمات في هذه الدورة</CardTitle></CardHeader>
        <CardContent className="pb-4">
          {d.evals.length === 0 ? <p className="text-sm text-muted-foreground">لا توجد تقييمات.</p> : (
            <ul className="divide-y">
              {d.evals.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <Link href={`/evaluations/${e.id}`} className="font-medium text-primary hover:underline">{TYPE_LABEL[e.type as EvalType]}</Link>
                    <p className="text-xs text-muted-foreground">المقيِّم: {e.evaluator} · <span className="ltr-nums">{fmtDateTime(e.submitted_at ?? e.updated_at)}</span></p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="ltr-nums font-semibold">{fmt(n(e.score))}</span>
                    <StatusBadge status={e.status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Box({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <Card className={strong ? "border-primary/40 bg-primary/5" : ""}><CardContent className="py-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="ltr-nums mt-1 text-end text-2xl font-bold">{value}</p>
      {sub && <p className="text-end text-xs text-muted-foreground">{sub}</p>}
    </CardContent></Card>
  );
}
