import { APP_TIMEZONE } from "@/lib/env";
import { IDLE_STATUSES } from "@/lib/presence";
import { addDays, dayKey, zonedDayStart } from "@/lib/time";
import type { PresenceStatus } from "@/lib/types";

export interface SessionLike {
  id: string;
  user_id: string;
  started_at: string;
  ended_at: string | null;
}

export interface PeriodLike {
  session_id: string;
  status: PresenceStatus;
  started_at: string;
  ended_at: string | null;
}

export interface Totals {
  /** وقت الجلسات الكلي */
  grossSec: number;
  /** وقت "بعيد" و"برجع بعد شوي" */
  idleSec: number;
  /** الساعات الفعلية = الكلي − الخمول */
  netSec: number;
}

type Interval = [number, number];

const ms = (s: string) => new Date(s).getTime();

function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Interval[] = [];
  for (const iv of sorted) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

function overlap(a: Interval, b: Interval): number {
  return Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));
}

/** حدود الجلسة (الجلسة المفتوحة تنتهي عند now) */
export function sessionBounds(s: SessionLike, now: number): Interval {
  const start = ms(s.started_at);
  const end = s.ended_at ? ms(s.ended_at) : Math.max(start, now);
  return [start, Math.max(start, end)];
}

/** فترات الخمول داخل الجلسة، مقصوصة على حدودها ومدموجة بدون تداخل */
export function idleIntervals(s: SessionLike, periods: PeriodLike[], now: number): Interval[] {
  const [start, end] = sessionBounds(s, now);
  return mergeIntervals(
    periods
      .filter((p) => p.session_id === s.id && IDLE_STATUSES.includes(p.status))
      .map((p): Interval => [Math.max(start, ms(p.started_at)), Math.min(end, p.ended_at ? ms(p.ended_at) : end)]),
  );
}

export function sessionTotals(s: SessionLike, periods: PeriodLike[], now = Date.now(), clip?: Interval): Totals {
  let bounds = sessionBounds(s, now);
  if (clip) bounds = [Math.max(bounds[0], clip[0]), Math.min(bounds[1], clip[1])];
  const grossMs = Math.max(0, bounds[1] - bounds[0]);
  const idleMs = idleIntervals(s, periods, now).reduce((acc, iv) => acc + overlap(iv, bounds), 0);
  return {
    grossSec: grossMs / 1000,
    idleSec: idleMs / 1000,
    netSec: Math.max(0, grossMs - idleMs) / 1000,
  };
}

export const emptyTotals = (): Totals => ({ grossSec: 0, idleSec: 0, netSec: 0 });

function addTo(t: Totals, x: Totals) {
  t.grossSec += x.grossSec;
  t.idleSec += x.idleSec;
  t.netSec += x.netSec;
}

/**
 * تقسيم كل جلسة على الأيام (بالتوقيت المحلي) — الجلسة اللي تعدّي منتصف الليل
 * تنقسم ساعاتها على اليومين بدقة.
 * ترجع Map: userId -> dayKey -> Totals
 */
export function totalsByUserAndDay(
  sessions: SessionLike[],
  periods: PeriodLike[],
  opts: { now?: number; tz?: string; fromKey?: string; toKey?: string } = {},
): Map<string, Map<string, Totals>> {
  const now = opts.now ?? Date.now();
  const tz = opts.tz ?? APP_TIMEZONE;
  const bySession = new Map<string, PeriodLike[]>();
  for (const p of periods) {
    const arr = bySession.get(p.session_id) ?? [];
    arr.push(p);
    bySession.set(p.session_id, arr);
  }

  const out = new Map<string, Map<string, Totals>>();
  for (const s of sessions) {
    const [start, end] = sessionBounds(s, now);
    const ps = bySession.get(s.id) ?? [];
    let key = dayKey(start, tz);
    let guard = 0;
    while (guard++ < 400) {
      const dStart = zonedDayStart(key, tz).getTime();
      const nextKey = addDays(key, 1);
      const dEnd = zonedDayStart(nextKey, tz).getTime();
      if (dStart >= end && !(start === end && dStart === start)) break;
      const inRange = (!opts.fromKey || key >= opts.fromKey) && (!opts.toKey || key <= opts.toKey);
      if (inRange) {
        const t = sessionTotals(s, ps, now, [dStart, dEnd]);
        const userMap = out.get(s.user_id) ?? new Map<string, Totals>();
        const dayT = userMap.get(key) ?? emptyTotals();
        addTo(dayT, t);
        userMap.set(key, dayT);
        out.set(s.user_id, userMap);
      }
      if (dEnd >= end) break;
      key = nextKey;
    }
  }
  return out;
}

/** جمع أيام ضمن مدى */
export function sumDays(days: Map<string, Totals> | undefined, fromKey: string, toKey: string): Totals {
  const t = emptyTotals();
  if (!days) return t;
  for (const [k, v] of days) if (k >= fromKey && k <= toKey) addTo(t, v);
  return t;
}
