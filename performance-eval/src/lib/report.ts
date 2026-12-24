import "server-only";
import type { PoolClient } from "pg";
import { HttpError } from "./db";
import { getScale, hrResults, type ResultRow } from "./queries";
import { LEVEL_LABEL, PROGRESS_LABEL, TYPE_LABEL, fmt, fmtDate, ratingFor, type EvalType, type ProgressStatus } from "./labels";
import { buildWorkbook } from "./excel";
import { RtlPdf } from "./pdf";

export type ReportFilter = { cycle: string; department?: string | null; manager?: string | null };

async function load(db: PoolClient, f: ReportFilter) {
  const c = await db.query(`select name, start_date, end_date, manager_weight, hr_weight from pe.cycles where id = $1`, [f.cycle]);
  if (!c.rows[0]) throw new HttpError(403, "غير مصرح");
  const cycle = { ...c.rows[0], manager_weight: Number(c.rows[0].manager_weight), hr_weight: Number(c.rows[0].hr_weight) };
  const results = await hrResults(db, f.cycle, f);
  const scale = await getScale(db);
  const names: string[] = [];
  if (f.department) names.push(`القسم: ${(await db.query(`select name from pe.departments where id = $1`, [f.department])).rows[0]?.name ?? "—"}`);
  if (f.manager) names.push(`المدير: ${(await db.query(`select full_name from pe.users where id = $1`, [f.manager])).rows[0]?.full_name ?? "—"}`);
  const subtitle = [
    `${fmtDate(cycle.start_date)} – ${fmtDate(cycle.end_date)}`,
    `وزن المدير ${cycle.manager_weight}% · وزن الموارد البشرية ${cycle.hr_weight}%`,
    ...names,
    `تاريخ التصدير ${fmtDate(new Date())}`,
  ].join(" · ");
  const managers = results.filter((r) => r.as_manager_expected > 0 || r.as_manager_submitted > 0);
  return { cycle, results, scale, subtitle, managers };
}

const st = (s: string) => PROGRESS_LABEL[(s as ProgressStatus) ?? "not_started"];

export async function exportExcel(db: PoolClient, f: ReportFilter): Promise<{ buf: Buffer; name: string }> {
  const { cycle, results, scale, subtitle, managers } = await load(db, f);
  const ids = results.map((r) => r.employee_id);
  const details = await db.query(
    `select e.type, ev.full_name evaluator, ee.full_name evaluatee, e.status, q.text, q.weight, a.score, a.note, e.general_note
       from pe.evaluations e
       join pe.users ev on ev.id = e.evaluator_id join pe.users ee on ee.id = e.evaluatee_id
       join pe.questions q on q.cycle_id = e.cycle_id and q.type = e.type and q.is_active
                         and (q.target_level is null or q.target_level = e.evaluatee_level)
       left join pe.answers a on a.evaluation_id = e.id and a.question_id = q.id
      where e.cycle_id = $1 and e.evaluatee_id = any($2::uuid[])
      order by ee.full_name, e.type, ev.full_name, q.sort_order`,
    [f.cycle, ids],
  );
  const num = (v: number | null) => (v === null ? null : Number(v));
  const buf = await buildWorkbook([
    {
      name: "النتائج النهائية",
      title: `النتائج النهائية — ${cycle.name}`,
      subtitle,
      columns: [
        { header: "الرقم الوظيفي", width: 12 }, { header: "الموظف", width: 22 }, { header: "المسمى", width: 20 }, { header: "المستوى", width: 18 },
        { header: "القسم", width: 18 }, { header: "المدير المباشر", width: 20 },
        { header: "حالة تقييم المدير", width: 16 }, { header: "نتيجة المدير (من 100)", width: 14, numFmt: "0.00" },
        { header: "حالة تقييم HR", width: 16 }, { header: "نتيجة HR (من 100)", width: 14, numFmt: "0.00" },
        { header: `المدير × ${cycle.manager_weight}%`, width: 13, numFmt: "0.00" }, { header: `HR × ${cycle.hr_weight}%`, width: 12, numFmt: "0.00" },
        { header: "النتيجة النهائية", width: 13, numFmt: "0.00" }, { header: "التقدير", width: 16 },
      ],
      rows: results.map((r) => [
        r.employee_no, r.full_name, r.job_title, LEVEL_LABEL[r.level], r.department_name, r.manager_name,
        st(r.manager_eval_status), num(r.manager_score), st(r.hr_eval_status), num(r.hr_score),
        r.manager_score === null ? null : Math.round(r.manager_score * cycle.manager_weight) / 100,
        r.hr_score === null ? null : Math.round(r.hr_score * cycle.hr_weight) / 100,
        num(r.final_score), r.rating ?? "غير مكتمل",
      ]),
    },
    {
      name: "تقييم الموظفين للمدراء",
      title: `نتيجة المدراء من تقييم موظفيهم (مستقلة) — ${cycle.name}`,
      subtitle,
      columns: [
        { header: "المدير", width: 22 }, { header: "القسم", width: 18 }, { header: "تقييمات مُرسلة", width: 14 },
        { header: "عدد الموظفين", width: 12 }, { header: "متوسط النتيجة (من 100)", width: 16, numFmt: "0.00" }, { header: "التقدير", width: 16 },
      ],
      rows: managers.map((m) => [m.full_name, m.department_name, m.as_manager_submitted, m.as_manager_expected, num(m.as_manager_score), ratingFor(m.as_manager_score, scale) ?? "—"]),
    },
    {
      name: "تفاصيل الإجابات",
      title: `تفاصيل الإجابات — ${cycle.name}`,
      subtitle,
      columns: [
        { header: "المُقيَّم", width: 20 }, { header: "نوع التقييم", width: 20 }, { header: "المقيِّم", width: 20 }, { header: "الحالة", width: 14 },
        { header: "السؤال", width: 48 }, { header: "الوزن", width: 8 }, { header: "الدرجة", width: 8 }, { header: "ملاحظة السؤال", width: 36 }, { header: "ملاحظات عامة", width: 36 },
      ],
      rows: details.rows.map((d) => [d.evaluatee, TYPE_LABEL[d.type as EvalType], d.evaluator, st(d.status), d.text, Number(d.weight), d.score === null ? null : Number(d.score), d.note, d.general_note]),
    },
  ]);
  return { buf, name: `تقرير ${cycle.name}.xlsx` };
}

export async function exportPdf(db: PoolClient, f: ReportFilter): Promise<{ buf: Buffer; name: string }> {
  const { cycle, results, scale, subtitle, managers } = await load(db, f);
  const pdf = new RtlPdf({ landscape: true, title: `تقرير ${cycle.name}` });
  pdf.heading(`النتائج النهائية — ${cycle.name}`, subtitle);
  const done = results.filter((r) => r.final_score !== null);
  const avg = done.length ? done.reduce((s, r) => s + (r.final_score ?? 0), 0) / done.length : null;
  pdf.doc.y += pdf.text(`عدد الموظفين ${results.length} · نتيجة نهائية مكتملة ${done.length} · متوسط النتيجة النهائية ${fmt(avg)}`, pdf.margin, pdf.doc.y, pdf.width, { size: 10.5, bold: true }) + 6;
  pdf.table(
    [
      { header: "الموظف", width: 3 }, { header: "القسم", width: 2.2 }, { header: "المدير المباشر", width: 2.4 },
      { header: "تقييم المدير", width: 1.6, align: "center" }, { header: "تقييم HR", width: 1.5, align: "center" },
      { header: "النتيجة النهائية", width: 1.6, align: "center" }, { header: "التقدير", width: 2 },
    ],
    results.map((r: ResultRow) => [
      r.full_name, r.department_name, r.manager_name,
      r.manager_score !== null ? fmt(r.manager_score) : st(r.manager_eval_status),
      r.hr_score !== null ? fmt(r.hr_score) : st(r.hr_eval_status),
      fmt(r.final_score), r.rating ?? "غير مكتمل",
    ]),
  );
  if (managers.length) {
    pdf.heading("نتيجة المدراء من تقييم موظفيهم", "نتيجة مستقلة لا تدخل في النتيجة النهائية للمدير");
    pdf.table(
      [{ header: "المدير", width: 3 }, { header: "القسم", width: 2.5 }, { header: "تقييمات مُرسلة", width: 2, align: "center" }, { header: "المتوسط", width: 1.6, align: "center" }, { header: "التقدير", width: 2 }],
      managers.map((m) => [m.full_name, m.department_name, `${m.as_manager_submitted} من ${m.as_manager_expected}`, fmt(m.as_manager_score), ratingFor(m.as_manager_score, scale) ?? "—"]),
    );
  }
  return { buf: await pdf.toBuffer("نظام تقييم الأداء الوظيفي — سري"), name: `تقرير ${cycle.name}.pdf` };
}
