import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StatusDot } from "@/components/status-dot";
import type { PresenceStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

const PALETTE = [
  "bg-indigo-100 text-indigo-700",
  "bg-sky-100 text-sky-700",
  "bg-teal-100 text-teal-700",
  "bg-rose-100 text-rose-700",
  "bg-violet-100 text-violet-700",
  "bg-orange-100 text-orange-700",
  "bg-lime-100 text-lime-800",
  "bg-fuchsia-100 text-fuchsia-700",
];

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "؟";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function colorFor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function UserAvatar({
  id,
  name,
  url,
  status,
  size = "md",
}: {
  id: string;
  name: string;
  url?: string | null;
  status?: PresenceStatus;
  size?: "sm" | "md" | "lg";
}) {
  const box = size === "lg" ? "size-14 text-lg" : size === "md" ? "size-10 text-sm" : "size-8 text-xs";
  const dot = size === "lg" ? "size-4" : "size-3";
  return (
    <span className="relative inline-block h-fit shrink-0 self-start">
      <Avatar className={box}>
        {url && <AvatarImage src={url} alt="" />}
        <AvatarFallback className={cn("font-semibold", colorFor(id))}>{initials(name)}</AvatarFallback>
      </Avatar>
      {status && (
        <StatusDot status={status} className={cn("absolute -bottom-0.5 -left-0.5 ring-2 ring-card", dot)} />
      )}
    </span>
  );
}
