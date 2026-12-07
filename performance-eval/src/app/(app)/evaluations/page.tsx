import type { Metadata } from "next";
import Link from "next/link";
import { pageQuery } from "@/lib/session";
import { n } from "@/lib/queries";
import { TYPE_LABEL, fmt, fmtDateTime, type EvalType } from "@/lib/labels";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata: Metadata = { title: "تقييماتي" };

export default async function MyEvaluations() {
  const rows = await pageQuery(async (db, me) => {
    // تقييماتي أنا كمقيِّم فقط (حتى لـ HR)
    const { rows } = await db.query(
      `select e.id, c.name cycle_name, e.type, e.status, u.full_name evaluatee_name, s.score, e.updated_at
         from pe.evaluations e join pe.cycles c on c.id = e.cycle_id
         left join pe.users u on u.id = e.evaluatee_id
         left join pe.evaluation_scores s on s.evaluation_id = e.id
        where e.evaluator_id = $1 order by c.start_date desc, u.full_name`,
      [me.id],
    );
    return rows as { id: string; cycle_name: string; type: EvalType; status: "draft" | "submitted"; evaluatee_name: string | null; score: string | null; updated_at: string }[];
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">تقييماتي</h1>
        <p className="text-sm text-muted-foreground">التقييمات التي كتبتها أنت.</p>
      </div>
      <Card>
        <CardContent className="px-0 sm:px-0">
          {rows.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground">لم تكتب أي تقييم بعد.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الشخص</TableHead>
                  <TableHead>النوع</TableHead>
                  <TableHead>الدورة</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead>الدرجة</TableHead>
                  <TableHead className="hidden sm:table-cell">آخر تحديث</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell><Link className="font-medium text-primary hover:underline" href={`/evaluations/${r.id}`}>{r.evaluatee_name ?? "—"}</Link></TableCell>
                    <TableCell className="text-muted-foreground">{TYPE_LABEL[r.type]}</TableCell>
                    <TableCell>{r.cycle_name}</TableCell>
                    <TableCell><StatusBadge status={r.status} /></TableCell>
                    <TableCell className="ltr-nums">{fmt(n(r.score))}</TableCell>
                    <TableCell className="ltr-nums hidden text-muted-foreground sm:table-cell">{fmtDateTime(r.updated_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
