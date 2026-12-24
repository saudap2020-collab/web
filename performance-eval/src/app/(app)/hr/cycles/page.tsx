import type { Metadata } from "next";
import Link from "next/link";
import { pageQuery } from "@/lib/session";
import { listCycles } from "@/lib/queries";
import { CYCLE_KIND, fmtDate } from "@/lib/labels";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CycleBadge } from "@/components/status-badge";
import { NewCycleForm } from "./new-cycle-form";

export const metadata: Metadata = { title: "دورات التقييم" };

export default async function CyclesPage() {
  const d = await pageQuery(async (db) => {
    const cycles = await listCycles(db);
    const { rows } = await db.query(
      `select c.id, (select count(*)::int from pe.questions q where q.cycle_id = c.id and q.is_active) questions,
              (select count(*)::int from pe.evaluations e where e.cycle_id = c.id) evaluations
         from pe.cycles c`);
    const counts = Object.fromEntries(rows.map((r) => [r.id, r]));
    return { cycles, counts };
  }, "hr");
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">دورات التقييم</h1>
        <p className="text-sm text-muted-foreground">لكل دورة تاريخ بداية ونهاية وبنود وأوزان خاصة بها (تُعدَّل من صفحة «البنود والأوزان» لصاحب الصلاحية فقط). بعد إغلاق الدورة أو انتهاء تاريخها لا يمكن تعديل التقييمات.</p>
      </div>
      <Card>
        <CardContent className="px-0 sm:px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>الدورة</TableHead>
                <TableHead>الحالة</TableHead>
                <TableHead className="hidden sm:table-cell">الفترة</TableHead>
                <TableHead className="hidden md:table-cell">الأوزان</TableHead>
                <TableHead>البنود / التقييمات</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.cycles.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <Link href={`/hr/cycles/${c.id}`} className="font-medium text-primary hover:underline">{c.name}</Link>
                    <span className="block text-xs text-muted-foreground">{CYCLE_KIND[c.kind]}</span>
                  </TableCell>
                  <TableCell><CycleBadge status={c.status} isOpen={c.is_open} /></TableCell>
                  <TableCell className="hidden text-xs sm:table-cell">{fmtDate(c.start_date)} – {fmtDate(c.end_date)}</TableCell>
                  <TableCell className="hidden text-xs md:table-cell">المدير <span className="ltr-nums">{c.manager_weight}%</span> · HR <span className="ltr-nums">{c.hr_weight}%</span></TableCell>
                  <TableCell className="ltr-nums">{d.counts[c.id]?.questions ?? 0} / {d.counts[c.id]?.evaluations ?? 0}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <NewCycleForm cycles={d.cycles.map((c) => ({ id: c.id, name: c.name }))} />
    </div>
  );
}
