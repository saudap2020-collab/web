import { Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EditSessionButton } from "@/components/edit-session-button";
import { sessionTotals, type PeriodLike } from "@/lib/hours";
import { formatDate, formatDateTime, formatDuration, formatTime, dayKey } from "@/lib/time";
import type { WorkSession } from "@/lib/types";

const REASON: Record<string, { label: string; className: string }> = {
  manual: { label: "يدوي", className: "" },
  auto_closed: { label: "إغلاق تلقائي", className: "border-amber-300 text-amber-700" },
  admin_edit: { label: "تعديل المدير", className: "border-indigo-300 text-indigo-700" },
};

export function SessionsTable({
  sessions,
  periods,
  names,
  editable = false,
  now = Date.now(),
}: {
  sessions: WorkSession[];
  periods: PeriodLike[];
  /** أسماء الموظفين (للأدمن) */
  names?: Map<string, string>;
  editable?: boolean;
  now?: number;
}) {
  if (!sessions.length) {
    return <p className="py-10 text-center text-sm text-muted-foreground">ما فيه جلسات في هذه الفترة</p>;
  }
  return (
    <Table data-testid="sessions-table">
      <TableHeader>
        <TableRow>
          {names && <TableHead>الموظف</TableHead>}
          <TableHead>التاريخ</TableHead>
          <TableHead>البداية</TableHead>
          <TableHead>النهاية</TableHead>
          <TableHead>المدة</TableHead>
          <TableHead>بعيد</TableHead>
          <TableHead>الصافي</TableHead>
          <TableHead>الإغلاق</TableHead>
          {editable && <TableHead className="w-12" />}
        </TableRow>
      </TableHeader>
      <TableBody>
        {sessions.map((s) => {
          const t = sessionTotals(s, periods, now);
          const reason = s.ended_reason ? REASON[s.ended_reason] : null;
          const crossesDay = s.ended_at && dayKey(s.ended_at) !== dayKey(s.started_at);
          return (
            <TableRow key={s.id} data-testid="session-row" data-session-id={s.id}>
              {names && <TableCell className="font-medium">{names.get(s.user_id) ?? "—"}</TableCell>}
              <TableCell>{formatDate(s.started_at)}</TableCell>
              <TableCell><span className="ltr-nums">{formatTime(s.started_at)}</span></TableCell>
              <TableCell><span className="ltr-nums">
                {s.ended_at ? (
                  <>
                    {formatTime(s.ended_at)}
                    {crossesDay && <span className="ms-1 text-xs text-muted-foreground">(+1)</span>}
                  </>
                ) : (
                  <Badge className="bg-emerald-600">جارية</Badge>
                )}
              </span></TableCell>
              <TableCell>{formatDuration(t.grossSec)}</TableCell>
              <TableCell className="text-amber-700 dark:text-amber-400">{formatDuration(t.idleSec)}</TableCell>
              <TableCell className="font-semibold" data-testid="session-net">
                {formatDuration(t.netSec)}
              </TableCell>
              <TableCell>
                {reason ? (
                  <span className="flex items-center gap-1">
                    <Badge variant="outline" className={reason.className} data-testid="session-reason">
                      {reason.label}
                    </Badge>
                    {s.edited_at && s.ended_reason !== "admin_edit" && (
                      <Pencil className="size-3 text-muted-foreground" aria-label="معدّلة" />
                    )}
                  </span>
                ) : (
                  "—"
                )}
                {s.edited_at && (
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    عُدّلت {formatDateTime(s.edited_at)}
                    {names && s.edited_by && <> بواسطة {names.get(s.edited_by) ?? "مدير"}</>}
                  </div>
                )}
              </TableCell>
              {editable && (
                <TableCell>
                  <EditSessionButton
                    session={{ id: s.id, started_at: s.started_at, ended_at: s.ended_at }}
                    employeeName={names?.get(s.user_id) ?? ""}
                  />
                </TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
