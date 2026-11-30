import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { SessionsTable } from "@/components/sessions-table";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireActiveUser } from "@/lib/auth";
import { sumDays, totalsByUserAndDay } from "@/lib/hours";
import { fetchSessionsInRange } from "@/lib/reports";
import { createClient } from "@/lib/supabase/server";
import { addDays, dayKey, monthStartKey, weekStartKey, zonedDayStart } from "@/lib/time";

export const metadata: Metadata = { title: "ساعاتي" };

function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

const MONTH_FMT = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function MyHoursPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const me = await requireActiveUser();
  const supabase = await createClient();
  const now = Date.now();

  const today = dayKey(now);
  const weekStart = weekStartKey(today);
  const monthStart = monthStartKey(today);
  const currentMonth = today.slice(0, 7);

  const sp = await searchParams;
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) && sp.month <= currentMonth ? sp.month : currentMonth;
  const tableFrom = `${month}-01`;
  const tableTo = addDays(`${shiftMonth(month, 1)}-01`, -1);

  // نجلب مدى يغطي: الأسبوع الحالي + الشهر الحالي + الشهر المعروض في الجدول
  const fetchFrom = [weekStart, monthStart, tableFrom].sort()[0];
  const fetchToKey = [today, tableTo].sort()[1];
  const { sessions, periods } = await fetchSessionsInRange(supabase, {
    from: zonedDayStart(fetchFrom),
    to: zonedDayStart(addDays(fetchToKey, 1)),
    userId: me.id,
  });

  const days = totalsByUserAndDay(sessions, periods, { now }).get(me.id);
  const todayT = sumDays(days, today, today);
  const weekT = sumDays(days, weekStart, today);
  const monthT = sumDays(days, monthStart, today);

  const tableStart = zonedDayStart(tableFrom).getTime();
  const tableEnd = zonedDayStart(addDays(tableTo, 1)).getTime();
  const tableSessions = sessions.filter((s) => {
    const st = new Date(s.started_at).getTime();
    return st >= tableStart && st < tableEnd;
  });

  return (
    <>
      <PageHeader
        title="ساعاتي"
        description="الساعات الفعلية = وقت الجلسة ناقص فترات «بعيد» و«برجع بعد شوي»"
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard title="اليوم" totals={todayT} testId="hours-today" />
        <StatCard title="هذا الأسبوع" totals={weekT} testId="hours-week" />
        <StatCard title="هذا الشهر" totals={monthT} testId="hours-month" />
      </div>
      <Card className="gap-2">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>جلسات {MONTH_FMT.format(new Date(`${month}-01T00:00:00Z`))}</CardTitle>
          <div className="flex gap-1">
            <Button asChild variant="outline" size="icon" aria-label="الشهر السابق">
              <Link href={`/me/hours?month=${shiftMonth(month, -1)}`}>
                <ChevronRight />
              </Link>
            </Button>
            {month < currentMonth && (
              <Button asChild variant="outline" size="icon" aria-label="الشهر التالي">
                <Link href={`/me/hours?month=${shiftMonth(month, 1)}`}>
                  <ChevronLeft />
                </Link>
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          <SessionsTable sessions={tableSessions} periods={periods} now={now} />
        </CardContent>
      </Card>
    </>
  );
}
