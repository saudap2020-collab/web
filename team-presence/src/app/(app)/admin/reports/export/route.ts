import { NextResponse, type NextRequest } from "next/server";
import { getCurrentProfile } from "@/lib/auth";
import { sessionTotals, totalsByUserAndDay } from "@/lib/hours";
import { fetchSessionsInRange } from "@/lib/reports";
import { parseReportRange } from "@/lib/report-range";
import { createClient } from "@/lib/supabase/server";
import { addDays, dayKey, hoursDecimal, toZonedInputValue, zonedDayStart } from "@/lib/time";
import { APP_TIMEZONE } from "@/lib/env";

const REASON: Record<string, string> = { manual: "يدوي", auto_closed: "إغلاق تلقائي", admin_edit: "تعديل المدير" };

function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  // حماية من حقن الصيغ في Excel
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(request: NextRequest) {
  // حماية على السيرفر: أدمن نشط فقط
  const me = await getCurrentProfile();
  if (!me || me.status !== "active" || me.role !== "admin") {
    return NextResponse.json({ error: "غير مصرّح" }, { status: 403 });
  }

  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  const now = Date.now();
  const range = parseReportRange(sp, now);
  const supabase = await createClient();

  const { data: profiles } = await supabase.from("profiles").select("id, full_name, email");
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  const { sessions, periods } = await fetchSessionsInRange(supabase, {
    from: zonedDayStart(range.from),
    to: zonedDayStart(addDays(range.to, 1)),
    userId: range.userId,
  });

  const lines: string[][] = [];
  lines.push(["# ملخص حسب الموظف", `من ${range.from} إلى ${range.to}`, `المنطقة الزمنية ${APP_TIMEZONE}`]);
  lines.push(["الموظف", "الإيميل", "إجمالي الساعات", "وقت الخمول (ساعة)", "صافي الساعات"]);
  const byUser = totalsByUserAndDay(sessions, periods, { now, fromKey: range.from, toKey: range.to });
  for (const [uid, days] of byUser) {
    let g = 0, i = 0, n = 0;
    for (const t of days.values()) {
      g += t.grossSec;
      i += t.idleSec;
      n += t.netSec;
    }
    const p = byId.get(uid);
    lines.push([p?.full_name ?? uid, p?.email ?? "", String(hoursDecimal(g)), String(hoursDecimal(i)), String(hoursDecimal(n))]);
  }

  lines.push([]);
  lines.push(["# الجلسات"]);
  lines.push([
    "الموظف",
    "الإيميل",
    "التاريخ",
    "البداية",
    "النهاية",
    "إجمالي الساعات",
    "وقت الخمول (ساعة)",
    "صافي الساعات",
    "سبب الإغلاق",
    "عدّلها",
    "وقت التعديل",
  ]);
  for (const s of [...sessions].reverse()) {
    const t = sessionTotals(s, periods, now);
    const p = byId.get(s.user_id);
    lines.push([
      p?.full_name ?? s.user_id,
      p?.email ?? "",
      dayKey(s.started_at),
      toZonedInputValue(s.started_at).replace("T", " "),
      s.ended_at ? toZonedInputValue(s.ended_at).replace("T", " ") : "جارية",
      String(hoursDecimal(t.grossSec)),
      String(hoursDecimal(t.idleSec)),
      String(hoursDecimal(t.netSec)),
      s.ended_reason ? REASON[s.ended_reason] : "",
      s.edited_by ? (byId.get(s.edited_by)?.full_name ?? s.edited_by) : "",
      s.edited_at ? toZonedInputValue(s.edited_at).replace("T", " ") : "",
    ]);
  }

  // BOM حتى يفتح Excel الملف العربي بشكل صحيح
  const body = "﻿" + lines.map((r) => r.map(csvCell).join(",")).join("\r\n");
  const filename = `hours_${range.from}_${range.to}.csv`;
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
