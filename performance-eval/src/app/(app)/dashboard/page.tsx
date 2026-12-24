import type { Metadata } from "next";
import Link from "next/link";
import { pageQuery } from "@/lib/session";
import { listCycles, listDepartments, listManagers, myTargets, myTypes, pickCycle, type Cycle, type Target } from "@/lib/queries";
import { CYCLE_KIND, LEVELS, LEVEL_LABEL, TYPE_HINT, fmt, fmtDate, type EvalType } from "@/lib/labels";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CycleBadge, StatusBadge } from "@/components/status-badge";
import { ParamSelect } from "@/components/filters";
import { StartEvaluationButton } from "@/components/start-evaluation";

export const metadata: Metadata = { title: "لوحتي" };

type SP = Promise<{ cycle?: string; department?: string; manager?: string; level?: string }>;

const SECTION_TITLE: Record<EvalType, string> = {
  manager_to_employee: "تقييم موظفيّ المباشرين",
  hr_to_employee: "تقييم الموارد البشرية (الجميع)",
  employee_to_manager: "تقييم مديري المباشر",
};

export default async function Dashboard({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const data = await pageQuery(async (db, me) => {
    const cycles = await listCycles(db);
    const cycle = pickCycle(cycles, sp.cycle);
    const types = myTypes(me);
    const sections: { type: EvalType; targets: Target[] }[] = [];
    if (cycle) {
      for (const type of types) {
        const f = type === "hr_to_employee" ? { department: sp.department, manager: sp.manager, level: sp.level } : {};
        sections.push({ type, targets: await myTargets(db, me, cycle.id, type, f) });
      }
    }
    const [departments, managers] = me.is_hr ? await Promise.all([listDepartments(db), listManagers(db)]) : [[], []];
    return { me, cycles, cycle, sections, departments, managers };
  });
  const { me, cycles, cycle, sections } = data;
  const all = sections.flatMap((s) => s.targets);
  const done = all.filter((t) => t.status === "submitted").length;
  const drafts = all.filter((t) => t.status === "draft").length;
  const pct = all.length ? Math.round((done / all.length) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">أهلاً {me.full_name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {LEVEL_LABEL[me.level]}{me.is_hr ? " · الموارد البشرية" : ""} — تظهر لك تقييماتك أنت فقط. تقييمك لمديرك سري ولا يظهر إلا لك وللموارد البشرية.
          </p>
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
              {!cycle.is_open && <span className="text-amber-700 dark:text-amber-300">الدورة غير مفتوحة للتعديل — العرض فقط.</span>}
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="المطلوب تقييمهم" value={all.length} />
            <Stat label="مكتمل" value={done} tone="ok" />
            <Stat label="مسودة" value={drafts} tone="warn" />
            <Stat label="نسبة الإنجاز" value={`${pct}%`} />
          </div>

          {sections.length === 0 && (
            <Card><CardContent className="py-10 text-center text-muted-foreground">
              لا يوجد أحد مطلوب منك تقييمه، ولا يوجد مدير مباشر مرتبط بحسابك. تواصل مع الموارد البشرية.
            </CardContent></Card>
          )}

          {sections.map((s) => (
            <section key={s.type} className="space-y-3">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                <h2 className="text-lg font-semibold">{SECTION_TITLE[s.type]}</h2>
                <p className="text-xs text-muted-foreground">{TYPE_HINT[s.type]}</p>
              </div>
              {s.type === "hr_to_employee" && (
                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                  <ParamSelect name="level" label="المستوى" value={sp.level ?? ""} allLabel="كل المستويات"
                    options={LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l] }))} />
                  <ParamSelect name="department" label="الإدارة/القسم" value={sp.department ?? ""} allLabel="الكل"
                    options={data.departments.map((d) => ({ value: d.id, label: d.name }))} />
                  <ParamSelect name="manager" label="المدير" value={sp.manager ?? ""} allLabel="كل المدراء"
                    options={data.managers.map((m) => ({ value: m.id, label: m.full_name }))} />
                  <Button asChild variant="outline" size="sm" className="sm:ms-auto">
                    <Link href={`/hr/reports?cycle=${cycle.id}`}>النتائج النهائية والتقارير</Link>
                  </Button>
                </div>
              )}
              {s.targets.length === 0 ? (
                <Card><CardContent className="py-6 text-center text-sm text-muted-foreground">لا يوجد أحد.</CardContent></Card>
              ) : (
                <ul className="grid gap-3 md:grid-cols-2">
                  {s.targets.map((t) => <TargetCard key={t.id} t={t} type={s.type} cycle={cycle} showManager={s.type === "hr_to_employee"} />)}
                </ul>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}

function TargetCard({ t, type, cycle, showManager }: { t: Target; type: EvalType; cycle: Cycle; showManager: boolean }) {
  return (
    <li>
      <Card className="h-full">
        <CardContent className="flex h-full flex-col gap-3 py-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-semibold">{t.full_name}</p>
              <p className="text-xs text-muted-foreground">
                {[LEVEL_LABEL[t.level], t.job_title, t.department, showManager && t.manager_name ? `المدير: ${t.manager_name}` : null].filter(Boolean).join(" · ")}
              </p>
            </div>
            <StatusBadge status={t.status ?? "not_started"} />
          </div>
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-muted-foreground">
              {t.status ? <>أُجيب <span className="ltr-nums">{t.answered}/{t.total}</span> · الدرجة <span className="ltr-nums font-medium text-foreground">{fmt(t.score)}</span></> : <>عدد البنود <span className="ltr-nums">{t.total}</span></>}
            </span>
            {t.evaluation_id ? (
              <Button asChild size="sm" variant={t.status === "submitted" || !cycle.is_open ? "outline" : "default"}>
                <Link href={`/evaluations/${t.evaluation_id}`}>{t.status === "submitted" || !cycle.is_open ? "عرض" : "أكمل التقييم"}</Link>
              </Button>
            ) : cycle.is_open ? (
              <StartEvaluationButton cycleId={cycle.id} evaluateeId={t.id} type={type} />
            ) : (
              <span className="text-xs text-muted-foreground">لم يُقيَّم</span>
            )}
          </div>
        </CardContent>
      </Card>
    </li>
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
