import { Clock3, Minus } from "lucide-react";
import { STATUS_META } from "@/lib/presence";
import type { PresenceStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

/** نقطة الحالة: "لا تزعج" فيها علامة ناقص، و"برجع بعد شوي" فيها ساعة */
export function StatusDot({ status, className }: { status: PresenceStatus; className?: string }) {
  const meta = STATUS_META[status];
  return (
    <span
      role="img"
      aria-label={meta.label}
      title={meta.label}
      data-status={status}
      className={cn("inline-grid size-3 shrink-0 place-items-center rounded-full text-white", meta.dot, className)}
    >
      {status === "dnd" && <Minus className="size-[70%]" strokeWidth={4} />}
      {status === "brb" && <Clock3 className="size-[75%]" strokeWidth={3} />}
    </span>
  );
}

export function StatusLabel({ status, className }: { status: PresenceStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm", STATUS_META[status].text, className)}>
      <StatusDot status={status} />
      {STATUS_META[status].label}
    </span>
  );
}
