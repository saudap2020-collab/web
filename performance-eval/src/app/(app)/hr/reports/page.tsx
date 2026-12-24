import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileText } from "lucide-react";
import { pageQuery } from "@/lib/session";
import { getScale, hrResults, listCycles, listDepartments, listManagers, pickCycle } from "@/lib/queries";
import { LEVEL_LABEL, fmt, ratingFor } from "@/lib/labels";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ParamSelect } from "@/components/filters";
import { CycleBadge, StatusBadge } from "@/components/status-badge";
import type { ProgressStatus } from "@/lib/labels";

export const metadata: Metadata = { title: "النتائج والتقارير" };

type SP = Promise<{ cycle?: string; department?: string; manager?: string }>;

export default async function Reports({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const d = await pageQuery(async (db) => {
    const cycles = await listCycles(db);
    const cycle = pickCycle(cycles, sp.cycle);
    const [results, departments, managers, scale] = await Promise.all([
      cycle ? hrResults(db, cycle.id, { department: sp.department, manager: sp.manager }) : [],
      listDepartments(db), listManagers(db), getScale(db),
    ]);
    return { cycles, cycle, results, departments, managers, scale };
  }, "hr");
  const { cycle, results, scale } = d;
  const complete = results.filter((r) => r.final_score !== null);
  const avg = complete.length ? complete.reduce((s, r) => s + (r.final_score ?? 0), 0) / complete.length : null;
  const dist = scale.map((s) => ({ label: s.label, count: complete.filter((r) => r.rating === s.label).length }));
  const mgrs = results.filter((r) => r.as_manager_expected > 0 || r.as_manager_submitted > 0);
  const qs = new URLSearchParams(Object.entries({ cycle: cycle?.id ?? "", department: sp.department ?? "", manager: sp.manager ?? "" }).filter(([, v]) => v));

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">النتائج والتقارير</h1>
          {cycle && (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {cycle.name} <CycleBadge status={cycle.status} isOpen={cycle.is_open} />
              · النتيجة النهائية = تقييم المدير × <span className="ltr-nums">{cycle.manager_weight}%</span> + تقييم HR × <span className="ltr-nums">{cycle.hr_weight}%</span>
            </p>
          )}
        </div>
        {cycle && (
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm"><a href={`/api/hr/reports/export?${qs}&format=xlsx`}><Download /> Excel</a></Button>
            <Button asChild variant="outline" size="sm"><a href={`/api/hr/reports/export?${qs}&format=pdf`}><FileText /> PDF</a></Button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <ParamSelect name="cycle" label="الدورة" value={cycle?.id ?? ""} options={d.cycles.map((c) => ({ value: c.id, label: c.name }))} />
        <ParamSelect name="department" label="القسم" value={sp.department ?? ""} allLabel="كل الأقسام" options={d.departments.map((x) => ({ value: x.id, label: x.name }))} />
        <ParamSelect name="manager" label="المدير" value={sp.manager ?? ""} allLabel="كل المدراء" options={d.managers.map((x) => ({ value: x.id, label: x.full_name }))} />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="الموظفون" value={results.length} />
        <Stat label="نتيجة نهائية مكتملة" value={`${complete.length}`} />
        <Stat label="متوسط النتيجة النهائية" value={fmt(avg)} />
        <Card><CardContent className="py-3">
          <p className="mb-1 text-xs text-muted-foreground">توزيع التقديرات</p>
          <ul className="space-y-0.5 text-xs">
            {dist.map((x) => (
              <li key={x.label} className="flex items-center gap-2">
                <span className="w-24 shrink-0">{x.label}</span>
                <span className="h-2 rounded bg-primary/70" style={{ width: `${complete.length ? (x.count / complete.length) * 100 : 0}%`, minWidth: x.count ? 6 : 0 }} />
                <span className="ltr-nums text-muted-foreground">{x.count}</span>
              </li>
            ))}
          </ul>
        </CardContent></Card>
      </div>

      <Card>
        <CardHeader><CardTitle>النتائج النهائية للموظفين</CardTitle></CardHeader>
        <CardContent className="px-0 pb-2 sm:px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>الموظف</TableHead>
                <TableHead className="hidden md:table-cell">القسم</TableHead>
                <TableHead className="hidden md:table-cell">المدير المباشر</TableHead>
                <TableHead>تقييم المدير</TableHead>
                <TableHead>تقييم HR</TableHead>
                <TableHead>النهائية</TableHead>
                <TableHead>التقدير</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {results.length === 0 && <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">لا توجد نتائج</TableCell></TableRow>}
              {results.map((r) => (
                <TableRow key={r.employee_id}>
                  <TableCell>
                    <Link href={`/hr/employees/${r.employee_id}?cycle=${cycle?.id}`} className="font-medium text-primary hover:underline">{r.full_name}</Link>
                    <span className="block text-xs text-muted-foreground">{[LEVEL_LABEL[r.level], r.job_title].filter(Boolean).join(" · ")}</span>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{r.department_name ?? "—"}</TableCell>
                  <TableCell className="hidden md:table-cell">{r.manager_name ?? "—"}</TableCell>
                  <TableCell><ScoreCell score={r.manager_score} status={r.manager_eval_status} /></TableCell>
                  <TableCell><ScoreCell score={r.hr_score} status={r.hr_eval_status} /></TableCell>
                  <TableCell className="ltr-nums font-bold">{fmt(r.final_score)}</TableCell>
                  <TableCell>{r.rating ?? <span className="text-xs text-muted-foreground">غير مكتمل</span>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>نتيجة المدراء من تقييم موظفيهم</CardTitle>
          <p className="text-sm text-muted-foreground">نتيجة مستقلة للمدير (لا تدخل في نتيجته النهائية).</p>
        </CardHeader>
        <CardContent className="px-0 pb-2 sm:px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>المدير</TableHead>
                <TableHead>القسم</TableHead>
                <TableHead>تقييمات مُرسلة</TableHead>
                <TableHead>المتوسط</TableHead>
                <TableHead>التقدير</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mgrs.length === 0 && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">لا يوجد مدراء ضمن الفلتر</TableCell></TableRow>}
              {mgrs.map((m) => (
                <TableRow key={m.employee_id}>
                  <TableCell><Link href={`/hr/employees/${m.employee_id}?cycle=${cycle?.id}`} className="font-medium text-primary hover:underline">{m.full_name}</Link></TableCell>
                  <TableCell>{m.department_name ?? "—"}</TableCell>
                  <TableCell className="ltr-nums">{m.as_manager_submitted} / {m.as_manager_expected}</TableCell>
                  <TableCell className="ltr-nums font-bold">{fmt(m.as_manager_score)}</TableCell>
                  <TableCell>{ratingFor(m.as_manager_score, scale) ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function ScoreCell({ score, status }: { score: number | null; status: string }) {
  return score !== null ? <span className="ltr-nums">{fmt(score)}</span> : <StatusBadge status={status as ProgressStatus} />;
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <Card><CardContent className="py-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="ltr-nums mt-1 text-end text-2xl font-bold">{value}</p>
    </CardContent></Card>
  );
}
