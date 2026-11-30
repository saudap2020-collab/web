import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDuration } from "@/lib/time";
import type { Totals } from "@/lib/hours";

export function StatCard({ title, totals, testId }: { title: string; totals: Totals; testId?: string }) {
  return (
    <Card className="gap-3 py-5" data-testid={testId}>
      <CardHeader className="px-5">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 px-5">
        <div className="text-3xl font-bold" data-testid={testId && `${testId}-net`}>
          {formatDuration(totals.netSec)}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>الإجمالي: {formatDuration(totals.grossSec)}</span>
          <span className="text-amber-700 dark:text-amber-400">بعيد: {formatDuration(totals.idleSec)}</span>
        </div>
      </CardContent>
    </Card>
  );
}
