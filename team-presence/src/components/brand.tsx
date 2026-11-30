import Link from "next/link";
import { cn } from "@/lib/utils";

export function Brand({ className, href = "/dashboard" }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn("flex items-center gap-2 font-bold text-lg", className)}>
      <span className="relative grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
          <circle cx="12" cy="9" r="4" />
          <path d="M4 20c1.2-3.6 4.2-5.6 8-5.6s6.8 2 8 5.6z" />
        </svg>
        <span className="absolute -top-0.5 -left-0.5 size-3 rounded-full border-2 border-background bg-emerald-500" />
      </span>
      حاضر
    </Link>
  );
}
