"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { send } from "@/lib/client";
import type { ScaleRow } from "@/lib/labels";

export function ScaleEditor({ scale }: { scale: ScaleRow[] }) {
  const router = useRouter();
  const [rows, setRows] = useState(scale.map((s) => ({ ...s, description: s.description ?? "" })));
  return (
      <Card>
        <CardHeader>
          <CardTitle>سلّم التقديرات</CardTitle>
          <p className="text-sm text-muted-foreground">كل تقدير يبدأ من «الحد الأدنى» حتى الحد الأدنى للتقدير الأعلى منه.</p>
        </CardHeader>
        <CardContent className="space-y-2 pb-5">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[5rem_1fr_auto] gap-2 sm:grid-cols-[5rem_10rem_1fr_auto]">
              <Input aria-label="الحد الأدنى" type="number" min={0} max={100} dir="ltr" value={r.min_score} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, min_score: Number(e.target.value) } : x))} />
              <Input aria-label="التقدير" value={r.label} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} />
              <Input aria-label="الوصف" className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto" value={r.description} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} />
              <Button size="icon" variant="ghost" aria-label="حذف" className="col-start-3 row-start-1 sm:col-start-auto" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setRows([...rows, { min_score: 0, label: "", description: "" }])}><Plus /> مستوى</Button>
            <Button size="sm" onClick={async () => {
              if (await send("/api/criteria/scale", "PUT", { scale: rows })) { toast.success("تم حفظ السلّم"); router.refresh(); }
            }}>حفظ السلّم</Button>
          </div>
        </CardContent>
      </Card>
  );
}
