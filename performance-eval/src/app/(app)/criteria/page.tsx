import type { Metadata } from "next";
import { pageQuery } from "@/lib/session";
import { getScale, listCycles, pickCycle } from "@/lib/queries";
import { Card, CardContent } from "@/components/ui/card";
import { ParamSelect } from "@/components/filters";
import { CriteriaEditor, type QuestionRow } from "./criteria-editor";

export const metadata: Metadata = { title: "البنود والأوزان" };

/** صفحة البنود والأوزان: فقط لصاحب صلاحية can_manage_criteria (وقاعدة البيانات تفرضها أيضاً) */
export default async function CriteriaPage({ searchParams }: { searchParams: Promise<{ cycle?: string }> }) {
  const sp = await searchParams;
  const d = await pageQuery(async (db) => {
    const cycles = await listCycles(db);
    const cycle = pickCycle(cycles, sp.cycle);
    const questions = cycle
      ? (await db.query(
          `select q.id, q.type, q.text, q.weight::float weight, q.sort_order, q.is_active, q.target_level,
                  exists (select 1 from pe.answers a where a.question_id = q.id) used
             from pe.questions q where q.cycle_id = $1
            order by q.type, q.is_active desc, q.sort_order, q.created_at`, [cycle.id])).rows as QuestionRow[]
      : [];
    return { cycles, cycle, questions, scale: await getScale(db) };
  }, "criteria");
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">البنود والأوزان</h1>
          <p className="text-sm text-muted-foreground">
            هذه الصفحة متاحة فقط لصاحب صلاحية تعديل البنود والأوزان. كل بند يتبع نوع تقييم، ويمكن تخصيصه لمستوى وظيفي معيّن.
          </p>
        </div>
        {d.cycles.length > 0 && (
          <ParamSelect name="cycle" label="الدورة" value={d.cycle?.id ?? ""} options={d.cycles.map((c) => ({ value: c.id, label: c.name }))} />
        )}
      </div>
      {d.cycle ? (
        <CriteriaEditor key={d.cycle.id} cycle={d.cycle} questions={d.questions} scale={d.scale} />
      ) : (
        <Card><CardContent className="py-10 text-center text-muted-foreground">لا توجد دورات. أنشئ دورة من «دورات التقييم».</CardContent></Card>
      )}
    </div>
  );
}
