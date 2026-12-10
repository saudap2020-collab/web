import type { Metadata } from "next";
import Link from "next/link";
import { pageQuery } from "@/lib/session";
import { listCycles, listDepartments, listManagers, myTargets, pickCycle } from "@/lib/queries";
import { CYCLE_KIND, TYPE_FOR_ROLE, TYPE_LABEL, fmt, fmtDate } from "@/lib/labels";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CycleBadge, StatusBadge } from "@/components/status-badge";
import { ParamSelect } from "@/components/filters";
import { StartEvaluationButton } from "@/components/start-evaluation";

export const metadata: Metadata = { title: "لوحتي" };

type SP = Promise<{ cycle?: string; department?: string; manager?: string }>;

export default async function Dashboard({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const data = await pageQuery(async (db, me) => {
    const cycles = await listCycles(db);
    const cycle = pickCycle(cycles, sp.cycle);
    const isHr = me.role === "hr";
    const [targets, departments, managers] = await Promise.all([
      cycle ? myTargets(db, me, cycle.id, isHr ? { department: sp.department, manager: sp.manager } : {}) : [],
      isHr ? listDepartments(db) : [],
      isHr ? listManagers(db) : [],
    ]);
    return { me, cycles, cycle, targets, departments, managers };
  });
  const { me, cycles, cycle, targets } = data;
  const type = TYPE_FOR_ROLE[me.role];
  const done = targets.filter((t) => t.status === "submitted").length;
  const drafts = targets.filter((t) => t.status === "draft").length;
  const pct = targets.length ? Math.round((done / targets.length) * 100) : 0;

  const intro =
    me.role === "employee" ? "قيّم مديرك المباشر. تقييمك سري ولا يظهر إلا لك وللموارد البشرية."
    : me.role === "manager" ? "قيّم موظفيك المباشرين. تظهر لك تقييماتك أنت فقط."
    : "قيّمي جميع الموظفين بمعايير الموارد البشرية، وتابعي النتائج من صفحة النتائج والتقارير.";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">أهلاً {me.full_name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{intro}</p>
        </div>
        {cycles.length > 0 && (
          <ParamSelect name="cycle" label="دورة التقييم" value={cycle?.id ?? ""} options={cycles.map((c) => ({ value: c.id, label: c.name }))} />
        )}
      </div>

      {!cycle ? (
        <Card><CardContent className="py-10 text-center text-muted-foreground">لا توجد دورات تقييم حالياً.</CardContent></Card>
      ) : (
        <>
          <Card>
            <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-3 py-4 text-sm">
              <div className="flex items-center gap-2">
                <span className="font-semibold">{cycle.name}</span>
                <CycleBadge status={cycle.status} isOpen={cycle.is_open} />
              </div>
              <span className="text-muted-foreground">{CYCLE_KIND[cycle.kind]} · {fmtDate(cycle.start_date)} ← {fmtDate(cycle.end_date)}</span>
              <span className="text-muted-foreground">{TYPE_LABEL[type]}</span>
              {!cycle.is_open && <span className="text-amber-700 dark:text-amber-300">الدورة غير مفتوحة للتعديل — العرض فقط.</span>}
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="المطلوب تقييمهم" value={targets.length} />
            <Stat label="مكتمل" value={done} tone="ok" />
            <Stat label="مسودة" value={drafts} tone="warn" />
            <Stat label="نسبة الإنجاز" value={`${pct}%`} />
          </div>

          {me.role === "hr" && (
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
              <ParamSelect name="department" label="القسم" value={sp.department ?? ""} allLabel="كل الأقسام"
                options={data.departments.map((d) => ({ value: d.id, label: d.name }))} />
              <ParamSelect name="manager" label="المدير" value={sp.manager ?? ""} allLabel="كل المدراء"
                options={data.managers.map((m) => ({ value: m.id, label: m.full_name }))} />
              <Button asChild variant="outline" size="sm" className="sm:ms-auto">
                <Link href={`/hr/reports?cycle=${cycle.id}`}>النتائج النهائية والتقارير</Link>
              </Button>
            </div>
          )}

          {targets.length === 0 ? (
            <Card><CardContent className="py-10 text-center text-muted-foreground">
              {me.role === "employee" ? "لا يوجد مدير مباشر مرتبط بحسابك. تواصل مع الموارد البشرية." : "لا يوجد أحد مطلوب منك تقييمه."}
            </CardContent></Card>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {targets.map((t) => (
                <li key={t.id}>
                  <Card className="h-full">
                    <CardContent className="flex h-full flex-col gap-3 py-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold">{t.full_name}</p>
                          <p className="text-xs text-muted-foreground">
                            {[t.job_title, t.department, me.role === "hr" && t.manager_name ? `المدير: ${t.manager_name}` : null].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        <StatusBadge status={t.status ?? "not_started"} />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="text-muted-foreground">
                          {t.status ? <>أُجيب <span className="ltr-nums">{t.answered}/{t.total}</span> · الدرجة <span className="ltr-nums font-medium text-foreground">{fmt(t.score)}</span></> : <>عدد الأسئلة <span className="ltr-nums">{t.total}</span></>}
                        </span>
                        {t.evaluation_id ? (
                          <Button asChild size="sm" variant={t.status === "submitted" || !cycle.is_open ? "outline" : "default"}>
                            <Link href={`/evaluations/${t.evaluation_id}`}>{t.status === "submitted" || !cycle.is_open ? "عرض" : "أكمل التقييم"}</Link>
                          </Button>
                        ) : cycle.is_open ? (
                          <StartEvaluationButton cycleId={cycle.id} evaluateeId={t.id} />
                        ) : (
                          <span className="text-xs text-muted-foreground">لم يُقيَّم</span>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: "ok" | "warn" }) {
  return (
    <Card>
      <CardContent className="py-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`ltr-nums mt-1 text-end text-2xl font-bold ${tone === "ok" ? "text-emerald-600 dark:text-emerald-400" : tone === "warn" ? "text-amber-600 dark:text-amber-400" : ""}`}>{value}</p>
      </CardContent>
    </Card>
  );
}
