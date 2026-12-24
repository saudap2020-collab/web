import type { Metadata } from "next";
import Link from "next/link";
import { pageQuery } from "@/lib/session";
import { getEvaluation, getScale } from "@/lib/queries";
import { HttpError } from "@/lib/db";
import { LEVEL_LABEL, TYPE_LABEL, fmtDateTime } from "@/lib/labels";
import { StatusBadge } from "@/components/status-badge";
import { EvaluationForm } from "./evaluation-form";
import { ReopenButton } from "./reopen-button";

export const metadata: Metadata = { title: "التقييم" };

const UUID = /^[0-9a-f-]{36}$/i;

export default async function EvaluationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ev, scale, me } = await pageQuery(async (db, me) => {
    if (!UUID.test(id)) throw new HttpError(403, "غير مصرح");
    const [ev, scale] = await Promise.all([getEvaluation(db, id), getScale(db)]);
    return { ev, scale, me };
  });
  const editable = ev.evaluator_id === me.id && ev.status === "draft" && ev.cycle_open;

  return (
    <div className="space-y-5 pb-28">
      <div className="space-y-1">
        <Link href={me.is_hr && ev.evaluator_id !== me.id ? "/hr/evaluations" : "/dashboard"} className="text-sm text-muted-foreground hover:underline">→ رجوع</Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold sm:text-2xl">{TYPE_LABEL[ev.type]}: {ev.evaluatee_name ?? "—"}</h1>
          <StatusBadge status={ev.status} />
        </div>
        <p className="text-sm text-muted-foreground">
          {[LEVEL_LABEL[ev.evaluatee_level], ev.evaluatee_job, ev.evaluatee_department, ev.cycle_name].filter(Boolean).join(" · ")}
          {ev.evaluator_id !== me.id && <> · المقيِّم: {ev.evaluator_name}</>}
        </p>
        {ev.submitted_at && <p className="text-xs text-muted-foreground">أُرسل نهائياً في <span className="ltr-nums">{fmtDateTime(ev.submitted_at)}</span></p>}
        {!ev.cycle_open && <p className="text-sm text-amber-700 dark:text-amber-300">دورة التقييم مغلقة — لا يمكن التعديل.</p>}
        {me.is_hr && ev.evaluator_id !== me.id && ev.status === "submitted" && ev.cycle_open && <ReopenButton id={ev.id} />}
      </div>
      <EvaluationForm evaluation={ev} scale={scale} editable={editable} />
    </div>
  );
}
