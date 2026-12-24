"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CycleBadge } from "@/components/status-badge";
import { EVAL_TYPES, TYPE_LABEL, type EvalType } from "@/lib/labels";
import { send } from "@/lib/client";
import type { Cycle } from "@/lib/queries";
import { CycleFields } from "../new-cycle-form";

/** إدارة الدورة لـ HR: البيانات والتواريخ والفتح/الإغلاق. البنود والأوزان في صفحة مستقلة لصاحب الصلاحية. */
export function CycleEditor({ cycle, counts, evaluations, canManageCriteria }: {
  cycle: Cycle; counts: Partial<Record<EvalType, number>>; evaluations: number; canManageCriteria: boolean;
}) {
  const router = useRouter();
  const closed = cycle.status === "closed";
  const [v, setV] = useState({ name: cycle.name, kind: cycle.kind, start_date: cycle.start_date, end_date: cycle.end_date });

  async function setStatus(status: string, msg: string) {
    if (!confirm(msg)) return;
    if (await send(`/api/hr/cycles/${cycle.id}`, "PATCH", { status })) router.refresh();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold">{cycle.name}</h1>
          <CycleBadge status={cycle.status} isOpen={cycle.is_open} />
        </div>
        <div className="flex flex-wrap gap-2">
          {cycle.status !== "open" && (
            <Button variant="success" size="sm" onClick={() => setStatus("open", "فتح الدورة؟ سيتمكن الجميع من التقييم ضمن تاريخ البداية والنهاية.")}>فتح الدورة</Button>
          )}
          {cycle.status !== "closed" && (
            <Button variant="destructive" size="sm" onClick={() => setStatus("closed", "إغلاق الدورة؟ بعد الإغلاق لا يمكن تعديل أي تقييم أو بند فيها.")}>إغلاق الدورة</Button>
          )}
          {evaluations === 0 && (
            <Button variant="ghost" size="sm" onClick={async () => {
              if (confirm("حذف الدورة نهائياً مع بنودها؟") && (await send(`/api/hr/cycles/${cycle.id}`, "DELETE"))) router.push("/hr/cycles");
            }}><Trash2 /> حذف</Button>
          )}
        </div>
      </div>
      {closed && <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">الدورة مغلقة: لا يمكن تعديل التقييمات أو البنود أو الأوزان. أعد فتحها إذا احتجت تعديلاً (يُسجَّل في سجل العمليات).</p>}

      <Card>
        <CardHeader><CardTitle>بيانات الدورة</CardTitle></CardHeader>
        <CardContent className="pb-5">
          <form
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await send(`/api/hr/cycles/${cycle.id}`, "PATCH", v)) { toast.success("تم الحفظ"); router.refresh(); }
            }}
          >
            <CycleFields value={v} onChange={(p) => setV((s) => ({ ...s, ...p }))} />
            <div className="flex items-end"><Button type="submit" disabled={closed}><Save /> حفظ</Button></div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>البنود والأوزان</CardTitle>
          <p className="text-sm text-muted-foreground">
            الوزن في النتيجة النهائية: المدير <span className="ltr-nums">{cycle.manager_weight}%</span> · الموارد البشرية <span className="ltr-nums">{cycle.hr_weight}%</span>.
            تعديل البنود والأوزان متاح فقط لصاحب صلاحية «البنود والأوزان».
          </p>
        </CardHeader>
        <CardContent className="space-y-3 pb-5 text-sm">
          <ul className="grid gap-1 sm:grid-cols-3">
            {EVAL_TYPES.map((t) => <li key={t}>{TYPE_LABEL[t]}: <span className="ltr-nums font-medium">{counts[t] ?? 0}</span> بند</li>)}
          </ul>
          {canManageCriteria && (
            <Button asChild size="sm" variant="outline"><Link href={`/criteria?cycle=${cycle.id}`}>تعديل البنود والأوزان</Link></Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
