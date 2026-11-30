import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { SessionsTable } from "@/components/sessions-table";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UserAvatar } from "@/components/user-avatar";
import { requireAdminPage } from "@/lib/auth";
import { emptyTotals, sumDays, totalsByUserAndDay, type Totals } from "@/lib/hours";
import { fetchSessionsInRange } from "@/lib/reports";
import { parseReportRange, presets } from "@/lib/report-range";
import { createClient } from "@/lib/supabase/server";
import { addDays, dayRange, formatDuration, hoursDecimal, zonedDayStart } from "@/lib/time";
import type { Profile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DailyChart } from "./daily-chart";

export const metadata: Metadata = { title: "التقارير" };

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminPage();
  const now = Date.now();
  const range = parseReportRange(await searchParams, now);
  const supabase = await createClient();

  const { data: profileRows } = await supabase.from("profiles").select("*").order("full_name");
  const profiles = (profileRows as Profile[]) ?? [];
  const names = new Map(profiles.map((p) => [p.id, p.full_name]));

  const { sessions, periods } = await fetchSessionsInRange(supabase, {
    from: zonedDayStart(range.from),
    to: zonedDayStart(addDays(range.to, 1)),
    userId: range.userId,
  });

  const byUser = totalsByUserAndDay(sessions, periods, { now, fromKey: range.from, toKey: range.to });
  const days = dayRange(range.from, range.to);

  const perUser = [...byUser.entries()]
    .map(([uid, dayMap]) => ({
      uid,
      name: names.get(uid) ?? "—",
      avatar: profiles.find((p) => p.id === uid)?.avatar_url ?? null,
      totals: sumDays(dayMap, range.from, range.to),
      activeDays: [...dayMap.values()].filter((t) => t.grossSec > 0).length,
      sessions: sessions.filter((s) => s.user_id === uid).length,
    }))
    .sort((a, b) => b.totals.netSec - a.totals.netSec);

  const grand: Totals = perUser.reduce((acc, r) => {
    acc.grossSec += r.totals.grossSec;
    acc.idleSec += r.totals.idleSec;
    acc.netSec += r.totals.netSec;
    return acc;
  }, emptyTotals());

  const chartData = days.map((d) => {
    let net = 0;
    let idle = 0;
    for (const m of byUser.values()) {
      const t = m.get(d);
      if (t) {
        net += t.netSec;
        idle += t.idleSec;
      }
    }
    return { day: d, net: hoursDecimal(net), idle: hoursDecimal(idle) };
  });

  const qs = new URLSearchParams({ from: range.from, to: range.to, ...(range.userId ? { user: range.userId } : {}) });

  return (
    <>
      <PageHeader title="التقارير" description="ساعات العمل حسب الفترة والموظف (توقيت الرياض)">
        <Button asChild variant="outline">
          <a href={`/admin/reports/export?${qs}`} data-testid="export-csv">
            <Download />
            تصدير CSV
          </a>
        </Button>
      </PageHeader>

      {/* الفلاتر: نموذج GET عادي */}
      <Card className="mb-6 py-4">
        <CardContent className="px-4">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1.5 text-sm">
              من
              <input
                type="date"
                name="from"
                defaultValue={range.from}
                dir="ltr"
                className="h-9 rounded-md border border-input bg-card px-3 shadow-xs"
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              إلى
              <input
                type="date"
                name="to"
                defaultValue={range.to}
                dir="ltr"
                className="h-9 rounded-md border border-input bg-card px-3 shadow-xs"
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              الموظف
              <select
                name="user"
                defaultValue={range.userId ?? ""}
                className="h-9 min-w-44 rounded-md border border-input bg-card px-3 shadow-xs"
                data-testid="report-user"
              >
                <option value="">كل الموظفين</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                    {p.status !== "active" ? " (غير نشط)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit">تطبيق</Button>
            <div className="flex flex-wrap gap-1.5 md:ms-auto">
              {presets(now).map((p) => {
                const active = p.from === range.from && p.to === range.to;
                const q = new URLSearchParams({ from: p.from, to: p.to, ...(range.userId ? { user: range.userId } : {}) });
                return (
                  <Link
                    key={p.label}
                    href={`/admin/reports?${q}`}
                    className={cn(
                      "rounded-full border px-3 py-1 text-sm",
                      active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                    )}
                  >
                    {p.label}
                  </Link>
                );
              })}
            </div>
          </form>
        </CardContent>
      </Card>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Summary title="صافي الساعات" value={formatDuration(grand.netSec)} accent testId="report-net" />
        <Summary title="إجمالي الساعات" value={formatDuration(grand.grossSec)} testId="report-gross" />
        <Summary title="وقت الخمول (بعيد)" value={formatDuration(grand.idleSec)} testId="report-idle" />
      </div>

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>الساعات اليومية</CardTitle>
          <CardDescription>صافي الساعات ووقت الخمول لكل يوم</CardDescription>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          <DailyChart data={chartData} />
        </CardContent>
      </Card>

      <Card className="mb-6 gap-2">
        <CardHeader>
          <CardTitle>حسب الموظف</CardTitle>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          {perUser.length ? (
            <Table data-testid="report-per-user">
              <TableHeader>
                <TableRow>
                  <TableHead>الموظف</TableHead>
                  <TableHead>إجمالي الساعات</TableHead>
                  <TableHead>وقت الخمول</TableHead>
                  <TableHead>صافي الساعات</TableHead>
                  <TableHead>أيام العمل</TableHead>
                  <TableHead>الجلسات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {perUser.map((r) => (
                  <TableRow key={r.uid}>
                    <TableCell>
                      <Link href={`/admin/reports?${new URLSearchParams({ from: range.from, to: range.to, user: r.uid })}`} className="flex items-center gap-2 font-medium hover:underline">
                        <UserAvatar id={r.uid} name={r.name} url={r.avatar} size="sm" />
                        {r.name}
                      </Link>
                    </TableCell>
                    <TableCell>{formatDuration(r.totals.grossSec)}</TableCell>
                    <TableCell className="text-amber-700 dark:text-amber-400">{formatDuration(r.totals.idleSec)}</TableCell>
                    <TableCell className="font-semibold">{formatDuration(r.totals.netSec)}</TableCell>
                    <TableCell><span className="ltr-nums">{r.activeDays}</span></TableCell>
                    <TableCell><span className="ltr-nums">{r.sessions}</span></TableCell>
                  </TableRow>
                ))}
              </TableBody>
              {perUser.length > 1 && (
                <TableFooter>
                  <TableRow>
                    <TableCell>المجموع</TableCell>
                    <TableCell>{formatDuration(grand.grossSec)}</TableCell>
                    <TableCell>{formatDuration(grand.idleSec)}</TableCell>
                    <TableCell>{formatDuration(grand.netSec)}</TableCell>
                    <TableCell />
                    <TableCell><span className="ltr-nums">{sessions.length}</span></TableCell>
                  </TableRow>
                </TableFooter>
              )}
            </Table>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">ما فيه ساعات مسجلة في هذه الفترة</p>
          )}
        </CardContent>
      </Card>

      <Card className="gap-2">
        <CardHeader>
          <CardTitle>الجلسات</CardTitle>
          <CardDescription>تقدر تعدّل أي جلسة (مثلاً موظف نسي ينهي الدوام). يتسجل مين عدّل ومتى.</CardDescription>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          <SessionsTable sessions={sessions} periods={periods} names={names} editable now={now} />
        </CardContent>
      </Card>
    </>
  );
}

function Summary({ title, value, accent, testId }: { title: string; value: string; accent?: boolean; testId?: string }) {
  return (
    <Card className={cn("gap-2 py-5", accent && "border-primary/40 bg-accent/40")}>
      <CardHeader className="px-5">
        <CardDescription>{title}</CardDescription>
      </CardHeader>
      <CardContent className="px-5 text-3xl font-bold" data-testid={testId}>
        {value}
      </CardContent>
    </Card>
  );
}
