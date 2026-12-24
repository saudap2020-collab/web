export type EvalType = "employee_to_manager" | "manager_to_employee" | "hr_to_employee";
export type EvalStatus = "draft" | "submitted";
export type Level = "ceo" | "director" | "section_manager" | "employee";

/** المستويات من الأعلى للأدنى */
export const LEVELS: Level[] = ["ceo", "director", "section_manager", "employee"];
export const LEVEL_LABEL: Record<Level, string> = {
  ceo: "رئيس تنفيذي / مدير إدارات",
  director: "مدير إدارة",
  section_manager: "مدير قسم",
  employee: "موظف",
};
export const levelRank = (l: Level) => 4 - LEVELS.indexOf(l);

export const TYPE_LABEL: Record<EvalType, string> = {
  employee_to_manager: "تقييم المدير المباشر",
  manager_to_employee: "تقييم المدير لموظفيه",
  hr_to_employee: "تقييم الموارد البشرية",
};
export const TYPE_SHORT: Record<EvalType, string> = {
  employee_to_manager: "موظف ← مدير",
  manager_to_employee: "مدير ← موظف",
  hr_to_employee: "HR ← موظف",
};
export const TYPE_HINT: Record<EvalType, string> = {
  employee_to_manager: "يعبّيه كل شخص عن مديره المباشر — نتيجة مستقلة للمدير",
  manager_to_employee: "يعبّيه المدير عن موظفيه المباشرين",
  hr_to_employee: "يعبّيه موظف الموارد البشرية عن الجميع",
};
export const EVAL_TYPES: EvalType[] = ["manager_to_employee", "hr_to_employee", "employee_to_manager"];


export const CYCLE_KIND: Record<string, string> = {
  annual: "سنوي",
  semiannual: "نصف سنوي",
  quarterly: "ربع سنوي",
  other: "أخرى",
};
export const CYCLE_STATUS: Record<string, string> = { draft: "مسودة", open: "مفتوحة", closed: "مغلقة" };

export type ProgressStatus = "not_started" | "draft" | "submitted";
export const PROGRESS_LABEL: Record<ProgressStatus, string> = {
  not_started: "لم يبدأ",
  draft: "غير مكتمل (مسودة)",
  submitted: "مكتمل",
};

export type ScaleRow = { min_score: number; label: string; description: string | null };

export function ratingFor(score: number | null | undefined, scale: ScaleRow[]): string | null {
  if (score === null || score === undefined || Number.isNaN(score)) return null;
  const sorted = [...scale].sort((a, b) => b.min_score - a.min_score);
  return sorted.find((s) => score >= s.min_score)?.label ?? null;
}

/** النتيجة الموزونة (0-100) = Σ(درجة × وزن) ÷ Σ(أوزان الأسئلة المجابة) */
export function weightedScore(items: { score: number | null; weight: number }[]): number | null {
  let sw = 0;
  let s = 0;
  for (const i of items) {
    if (i.score === null || i.score === undefined || Number.isNaN(i.score)) continue;
    sw += i.weight;
    s += i.score * i.weight;
  }
  return sw > 0 ? Math.round((s / sw) * 100) / 100 : null;
}

export function fmt(n: number | string | null | undefined, digits = 2): string {
  if (n === null || n === undefined || n === "") return "—";
  const v = typeof n === "string" ? Number(n) : n;
  return Number.isFinite(v) ? Number(v.toFixed(digits)).toString() : "—";
}

export function fmtDate(d: string | Date | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { year: "numeric", month: "short", day: "numeric", timeZone: "Asia/Riyadh" });
}
export function fmtDateTime(d: string | Date | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleString("ar-SA-u-ca-gregory-nu-latn", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Riyadh" });
}
