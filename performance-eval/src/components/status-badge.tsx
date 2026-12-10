import { cn } from "@/lib/utils";
import { PROGRESS_LABEL, type ProgressStatus } from "@/lib/labels";

const STYLES: Record<ProgressStatus, string> = {
  submitted: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  draft: "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30",
  not_started: "bg-muted text-muted-foreground border-border",
};

export function StatusBadge({ status, className }: { status: ProgressStatus | null | undefined; className?: string }) {
  const s = (status ?? "not_started") as ProgressStatus;
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", STYLES[s], className)}>
      {PROGRESS_LABEL[s]}
    </span>
  );
}

export function CycleBadge({ status, isOpen }: { status: string; isOpen: boolean }) {
  const label = status === "closed" ? "مغلقة" : status === "draft" ? "مسودة (غير منشورة)" : isOpen ? "مفتوحة" : "خارج فترة التقييم";
  return (
    <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-xs",
      isOpen ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-border bg-muted text-muted-foreground")}>
      {label}
    </span>
  );
}
