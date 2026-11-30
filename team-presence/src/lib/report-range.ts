import { addDays, dayKey, isValidDayKey, monthStartKey, weekStartKey } from "@/lib/time";

export interface ReportRange {
  from: string;
  to: string;
  userId: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** قراءة الفلاتر من الرابط مع قيم افتراضية آمنة (الأسبوع الحالي، حد أقصى سنة) */
export function parseReportRange(sp: Record<string, string | string[] | undefined>, now = Date.now()): ReportRange {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const today = dayKey(now);
  let from = one(sp.from);
  let to = one(sp.to);
  if (!isValidDayKey(to) || to > today) to = today;
  if (!isValidDayKey(from)) from = weekStartKey(to);
  if (from > to) [from, to] = [to, from];
  if (addDays(from, 366) < to) from = addDays(to, -366);
  const user = one(sp.user);
  return { from, to, userId: user && UUID_RE.test(user) ? user : null };
}

export function presets(now = Date.now()) {
  const today = dayKey(now);
  return [
    { label: "اليوم", from: today, to: today },
    { label: "هذا الأسبوع", from: weekStartKey(today), to: today },
    { label: "هذا الشهر", from: monthStartKey(today), to: today },
    { label: "آخر 30 يوم", from: addDays(today, -29), to: today },
  ];
}
