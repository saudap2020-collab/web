import type { Metadata } from "next";
import Link from "next/link";
import { pageQuery } from "@/lib/session";
import { HttpError } from "@/lib/db";
import { listCycles } from "@/lib/queries";
import { CycleEditor, type QuestionRow } from "./cycle-editor";

export const metadata: Metadata = { title: "إدارة الدورة" };

export default async function CyclePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await pageQuery(async (db) => {
    const cycle = (await listCycles(db)).find((c) => c.id === id);
    if (!cycle) throw new HttpError(403, "غير مصرح");
    const { rows } = await db.query(
      `select q.id, q.type, q.text, q.weight::float weight, q.sort_order, q.is_active,
              exists (select 1 from pe.answers a where a.question_id = q.id) used
         from pe.questions q where q.cycle_id = $1 order by q.type, q.is_active desc, q.sort_order, q.created_at`, [id]);
    const ev = await db.query(`select count(*)::int n from pe.evaluations where cycle_id = $1`, [id]);
    return { cycle, questions: rows as QuestionRow[], evaluations: ev.rows[0].n as number };
  }, ["hr"]);
  return (
    <div className="space-y-5">
      <Link href="/hr/cycles" className="text-sm text-muted-foreground hover:underline">→ الدورات</Link>
      <CycleEditor cycle={d.cycle} questions={d.questions} evaluations={d.evaluations} />
    </div>
  );
}
