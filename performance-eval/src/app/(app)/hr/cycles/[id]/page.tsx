import type { Metadata } from "next";
import Link from "next/link";
import { pageQuery } from "@/lib/session";
import { HttpError } from "@/lib/db";
import { listCycles } from "@/lib/queries";
import { CycleEditor } from "./cycle-editor";

export const metadata: Metadata = { title: "إدارة الدورة" };

export default async function CyclePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await pageQuery(async (db, me) => {
    const cycle = (await listCycles(db)).find((c) => c.id === id);
    if (!cycle) throw new HttpError(403, "غير مصرح");
    const { rows } = await db.query(`select type, count(*)::int n from pe.questions where cycle_id = $1 and is_active group by type`, [id]);
    const ev = await db.query(`select count(*)::int n from pe.evaluations where cycle_id = $1`, [id]);
    return { cycle, counts: Object.fromEntries(rows.map((r) => [r.type, r.n])), evaluations: ev.rows[0].n as number, canManageCriteria: me.can_manage_criteria };
  }, "hr");
  return (
    <div className="space-y-5">
      <Link href="/hr/cycles" className="text-sm text-muted-foreground hover:underline">→ الدورات</Link>
      <CycleEditor cycle={d.cycle} counts={d.counts} evaluations={d.evaluations} canManageCriteria={d.canManageCriteria} />
    </div>
  );
}
