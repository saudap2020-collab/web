"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

export const selectClass =
  "h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:w-auto";

/** قائمة اختيار تغيّر معامل في الرابط (?cycle= / ?department= ...) */
export function ParamSelect({
  name, label, value, options, allLabel,
}: { name: string; label: string; value: string; options: { value: string; label: string }[]; allLabel?: string }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground sm:flex-row sm:items-center sm:gap-2">
      <span>{label}</span>
      <select
        className={selectClass + " text-foreground"}
        value={value}
        onChange={(e) => {
          const p = new URLSearchParams(sp.toString());
          if (e.target.value) p.set(name, e.target.value);
          else p.delete(name);
          router.push(`${path}?${p.toString()}`);
        }}
      >
        {allLabel !== undefined && <option value="">{allLabel}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}
