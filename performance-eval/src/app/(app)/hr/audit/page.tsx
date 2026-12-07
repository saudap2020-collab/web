import type { Metadata } from "next";
import Link from "next/link";
import { pageQuery } from "@/lib/session";
import { fmtDateTime } from "@/lib/labels";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ParamSelect } from "@/components/filters";

export const metadata: Metadata = { title: "سجل العمليات" };

const ACTION: Record<string, string> = {
  insert: "إضافة", update: "تعديل", delete: "حذف", login: "تسجيل دخول", logout: "تسجيل خروج",
  login_failed: "محاولة دخول فاشلة", password_changed: "تغيير كلمة المرور", password_reset: "إعادة تعيين كلمة المرور", export: "تصدير تقرير",
};
const ENTITY: Record<string, string> = {
  users: "مستخدم", departments: "قسم", cycles: "دورة", questions: "سؤال", rating_scale: "سلّم التقديرات",
  evaluations: "تقييم", answers: "إجابة", settings: "إعدادات", reports: "تقارير",
};
const PAGE = 100;

export default async function Audit({ searchParams }: { searchParams: Promise<{ entity?: string; page?: string }> }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const rows = await pageQuery(async (db) => {
    const params: unknown[] = [PAGE + 1, (page - 1) * PAGE];
    let where = "true";
    if (sp.entity && ENTITY[sp.entity]) { params.push(sp.entity); where = `entity = $3`; }
    const { rows } = await db.query(
      `select id, at, actor_name, action, entity, entity_id, details from pe.audit_log where ${where} order by id desc limit $1 offset $2`, params);
    return rows;
  }, ["hr"]);
  const more = rows.length > PAGE;
  const qs = (p: number) => `?${new URLSearchParams({ ...(sp.entity ? { entity: sp.entity } : {}), page: String(p) })}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">سجل العمليات</h1>
          <p className="text-sm text-muted-foreground">كل عملية تقييم أو تعديل أو دخول مسجّلة تلقائياً من قاعدة البيانات ولا يمكن تعديلها.</p>
        </div>
        <ParamSelect name="entity" label="العنصر" value={sp.entity ?? ""} allLabel="الكل" options={Object.entries(ENTITY).map(([value, label]) => ({ value, label }))} />
      </div>
      <Card>
        <CardContent className="px-0 sm:px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>الوقت</TableHead>
                <TableHead>المستخدم</TableHead>
                <TableHead>العملية</TableHead>
                <TableHead>التفاصيل</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice(0, PAGE).map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="ltr-nums whitespace-nowrap text-xs text-muted-foreground">{fmtDateTime(r.at)}</TableCell>
                  <TableCell className="whitespace-nowrap">{r.actor_name ?? "النظام"}</TableCell>
                  <TableCell className="whitespace-nowrap">{ACTION[r.action] ?? r.action} {ENTITY[r.entity] ?? r.entity}</TableCell>
                  <TableCell className="max-w-[28rem]">
                    {r.details ? (
                      <details>
                        <summary className="cursor-pointer text-xs text-primary">عرض</summary>
                        <pre dir="ltr" className="mt-1 max-h-60 overflow-auto rounded bg-muted p-2 text-start text-[11px] whitespace-pre-wrap">{JSON.stringify(r.details, null, 1)}</pre>
                      </details>
                    ) : <span className="text-xs text-muted-foreground">—</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <div className="flex justify-between text-sm">
        {page > 1 ? <Link className="text-primary hover:underline" href={qs(page - 1)}>→ الأحدث</Link> : <span />}
        {more && <Link className="text-primary hover:underline" href={qs(page + 1)}>الأقدم ←</Link>}
      </div>
    </div>
  );
}
