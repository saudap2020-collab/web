import type { PresenceStatus } from "@/lib/types";

/** الحالات اليدوية التي يختارها الموظف */
export type ManualStatus = "dnd" | "in_meeting" | "brb";

export const STATUS_META: Record<
  PresenceStatus,
  { label: string; dot: string; ring: string; text: string; badge: string }
> = {
  available: {
    label: "متاح",
    dot: "bg-emerald-500",
    ring: "ring-emerald-500/30",
    text: "text-emerald-700 dark:text-emerald-400",
    badge: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900",
  },
  in_meeting: {
    label: "في اجتماع",
    dot: "bg-red-500",
    ring: "ring-red-500/30",
    text: "text-red-700 dark:text-red-400",
    badge: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-900",
  },
  dnd: {
    label: "لا تزعج",
    dot: "bg-red-600",
    ring: "ring-red-600/30",
    text: "text-red-700 dark:text-red-400",
    badge: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-900",
  },
  brb: {
    label: "برجع بعد شوي",
    dot: "bg-amber-400",
    ring: "ring-amber-400/30",
    text: "text-amber-700 dark:text-amber-400",
    badge: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900",
  },
  away: {
    label: "بعيد",
    dot: "bg-amber-400",
    ring: "ring-amber-400/30",
    text: "text-amber-700 dark:text-amber-400",
    badge: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900",
  },
  offline: {
    label: "غير متصل",
    dot: "bg-zinc-400",
    ring: "ring-zinc-400/30",
    text: "text-zinc-500",
    badge: "bg-zinc-50 text-zinc-600 border-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:border-zinc-800",
  },
};

/** ترتيب العرض في لوحة الفريق والفلاتر */
export const STATUS_DISPLAY_ORDER: PresenceStatus[] = ["available", "in_meeting", "dnd", "brb", "away", "offline"];

/** الحالات التي تُخصم من صافي ساعات العمل */
export const IDLE_STATUSES: PresenceStatus[] = ["away", "brb"];

/**
 * حساب الحالة الفعلية حسب الأولوية:
 * لا تزعج (يدوي) ← في اجتماع ← بعيد (خمول أو "برجع بعد شوي") ← متاح
 * "غير متصل" لا يُحسب هنا: هو غياب المستخدم عن قناة الحضور.
 */
export function computeStatus(input: { manual: ManualStatus | null; idle: boolean }): PresenceStatus {
  if (input.manual === "dnd") return "dnd";
  if (input.manual === "in_meeting") return "in_meeting";
  if (input.manual === "brb") return "brb";
  if (input.idle) return "away";
  return "available";
}

/** المتتبَّع في قناة الحضور لكل تبويب */
export interface PresenceMeta {
  user_id: string;
  status: PresenceStatus;
  message: string | null;
  /** متى بدأت الحالة الحالية (ISO) */
  since: string;
}

/**
 * إذا فتح الموظف أكثر من تبويب، نختار "الأكثر حضوراً":
 * أي تبويب نشط يكفي ليكون الموظف متاحاً.
 */
const MERGE_RANK: Record<PresenceStatus, number> = {
  dnd: 0,
  in_meeting: 1,
  brb: 2,
  available: 3,
  away: 4,
  offline: 5,
};

export function pickMeta<T extends PresenceMeta>(metas: T[]): T | null {
  if (!metas.length) return null;
  return [...metas].sort((a, b) => {
    const r = MERGE_RANK[a.status] - MERGE_RANK[b.status];
    if (r !== 0) return r;
    // نفس الحالة: الأقدم "since" هو الأصح لمدة البقاء على الحالة
    return a.since.localeCompare(b.since);
  })[0];
}

export const MAX_STATUS_MESSAGE = 80;

export function sanitizeMessage(msg: string | null | undefined): string | null {
  const m = (msg ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_STATUS_MESSAGE);
  return m || null;
}
