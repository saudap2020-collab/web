import { APP_TIMEZONE } from "@/lib/env";

const LOCALE = "ar-SA-u-ca-gregory-nu-latn";

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(key: string, opts: Intl.DateTimeFormatOptions, locale = LOCALE) {
  const k = `${locale}|${key}`;
  let f = dtfCache.get(k);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, opts);
    dtfCache.set(k, f);
  }
  return f;
}

const toDate = (d: Date | string | number) => (d instanceof Date ? d : new Date(d));

export function formatTime(d: Date | string, tz = APP_TIMEZONE) {
  return dtf(`t-${tz}`, { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: true }).format(toDate(d));
}

export function formatDate(d: Date | string, tz = APP_TIMEZONE) {
  return dtf(`d-${tz}`, { timeZone: tz, year: "numeric", month: "short", day: "numeric", weekday: "short" }).format(
    toDate(d),
  );
}

export function formatDateTime(d: Date | string, tz = APP_TIMEZONE) {
  return dtf(`dt-${tz}`, {
    timeZone: tz,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(toDate(d));
}

/** "YYYY-MM-DD" في المنطقة الزمنية المحددة */
export function dayKey(d: Date | string | number, tz = APP_TIMEZONE): string {
  return dtf(`k-${tz}`, { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA").format(toDate(d));
}

/** فرق المنطقة الزمنية عن UTC بالمللي ثانية في لحظة معينة */
function tzOffsetMs(utcMs: number, tz: string): number {
  const parts = dtf(
    `o-${tz}`,
    {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    },
    "en-US",
  ).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** بداية اليوم (00:00) بالتوقيت المحلي، كلحظة UTC */
export function zonedDayStart(key: string, tz = APP_TIMEZONE): Date {
  const [y, m, d] = key.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let ms = guess - tzOffsetMs(guess, tz);
  // تصحيح ثاني في حال تغيّر التوقيت الصيفي
  ms = guess - tzOffsetMs(ms, tz);
  return new Date(ms);
}

export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** بداية الأسبوع (الأحد) */
export function weekStartKey(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = الأحد
  return addDays(key, -dow);
}

export function monthStartKey(key: string): string {
  return key.slice(0, 8) + "01";
}

export function isValidDayKey(s: string | undefined | null): s is string {
  return !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));
}

/** قائمة الأيام من from إلى to شاملة */
export function dayRange(from: string, to: string, max = 400): string[] {
  const out: string[] = [];
  let k = from;
  while (k <= to && out.length < max) {
    out.push(k);
    k = addDays(k, 1);
  }
  return out;
}

/** 5س 12د */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h === 0 && m === 0) return s > 0 ? "أقل من دقيقة" : "0د";
  if (h === 0) return `${m}د`;
  return `${h}س ${m}د`;
}

/** 01:02:03 */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map((n) => String(n).padStart(2, "0")).join(":");
}

export function hoursDecimal(totalSeconds: number, digits = 2): number {
  return Math.round((totalSeconds / 3600) * 10 ** digits) / 10 ** digits;
}

/** "منذ 5 دقائق" / "منذ ساعتين و10 د" */
export function timeAgo(d: Date | string, now = Date.now()): string {
  const sec = Math.max(0, Math.round((now - toDate(d).getTime()) / 1000));
  if (sec < 60) return "الآن";
  const min = Math.floor(sec / 60);
  if (min < 60) return `منذ ${min} د`;
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? `منذ ${h} س ${min % 60} د` : `منذ ${h} س`;
  const days = Math.floor(h / 24);
  if (days === 1) return "منذ يوم";
  if (days === 2) return "منذ يومين";
  return days <= 10 ? `منذ ${days} أيام` : `منذ ${days} يوم`;
}

/** قيمة لحقل datetime-local بالتوقيت المحلي للتطبيق */
export function toZonedInputValue(d: Date | string, tz = APP_TIMEZONE): string {
  const parts = dtf(
    `in-${tz}`,
    { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" },
    "en-US",
  ).formatToParts(toDate(d));
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour") === "24" ? "00" : g("hour")}:${g("minute")}`;
}

/** عكس toZonedInputValue: "YYYY-MM-DDTHH:mm" محلي ← Date (UTC) */
export function fromZonedInputValue(v: string, tz = APP_TIMEZONE): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(v);
  if (!m) return null;
  const start = zonedDayStart(m[1], tz).getTime();
  return new Date(start + (Number(m[2]) * 60 + Number(m[3])) * 60_000);
}
