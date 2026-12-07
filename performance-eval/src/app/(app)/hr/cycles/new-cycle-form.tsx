"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { selectClass } from "@/components/filters";
import { CYCLE_KIND } from "@/lib/labels";
import { send } from "@/lib/client";

export function CycleFields({ value, onChange }: {
  value: { name: string; kind: string; start_date: string; end_date: string; manager_weight: number | string; hr_weight: number | string };
  onChange: (v: Partial<typeof value>) => void;
}) {
  return (
    <>
      <div className="space-y-1 sm:col-span-2"><Label>اسم الدورة</Label><Input required value={value.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="مثلاً: التقييم السنوي 2027" /></div>
      <div className="space-y-1"><Label>النوع</Label>
        <select className={selectClass + " sm:w-full"} value={value.kind} onChange={(e) => onChange({ kind: e.target.value })}>
          {Object.entries(CYCLE_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <div className="space-y-1"><Label>تاريخ البداية</Label><Input type="date" required value={value.start_date} onChange={(e) => onChange({ start_date: e.target.value })} /></div>
      <div className="space-y-1"><Label>تاريخ النهاية</Label><Input type="date" required value={value.end_date} onChange={(e) => onChange({ end_date: e.target.value })} /></div>
      <div className="space-y-1"><Label>وزن تقييم المدير %</Label>
        <Input type="number" min={0} max={100} step="any" dir="ltr" required value={value.manager_weight}
          onChange={(e) => onChange({ manager_weight: e.target.value, hr_weight: e.target.value === "" ? "" : String(100 - Number(e.target.value)) })} />
      </div>
      <div className="space-y-1"><Label>وزن تقييم الموارد البشرية %</Label>
        <Input type="number" min={0} max={100} step="any" dir="ltr" required value={value.hr_weight}
          onChange={(e) => onChange({ hr_weight: e.target.value, manager_weight: e.target.value === "" ? "" : String(100 - Number(e.target.value)) })} />
      </div>
    </>
  );
}

export function NewCycleForm({ cycles }: { cycles: { id: string; name: string }[] }) {
  const router = useRouter();
  const y = new Date().getFullYear();
  const [v, setV] = useState({ name: "", kind: "annual", start_date: `${y}-01-01`, end_date: `${y}-12-31`, manager_weight: "90" as number | string, hr_weight: "10" as number | string, copy_from: cycles[0]?.id ?? "" });
  return (
    <Card>
      <CardHeader><CardTitle>دورة جديدة</CardTitle></CardHeader>
      <CardContent className="pb-5">
        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const j = await send("/api/hr/cycles", "POST", { ...v, copy_from: v.copy_from || null });
            if (j) {
              toast.success("تم إنشاء الدورة كمسودة — راجع الأسئلة ثم افتحها");
              router.push(`/hr/cycles/${j.id}`);
            }
          }}
        >
          <CycleFields value={v} onChange={(p) => setV((s) => ({ ...s, ...p }))} />
          <div className="space-y-1"><Label>نسخ الأسئلة من</Label>
            <select className={selectClass + " sm:w-full"} value={v.copy_from} onChange={(e) => setV({ ...v, copy_from: e.target.value })}>
              <option value="">— بدون (سأستورد ملف إكسل) —</option>
              {cycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="flex items-end"><Button type="submit">إنشاء الدورة</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}
