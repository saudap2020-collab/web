"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { send } from "@/lib/client";

export function DepartmentsManager({ departments }: { departments: { id: string; name: string; members: number }[] }) {
  const router = useRouter();
  const [name, setName] = useState("");
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">الأقسام</h2>
      <form
        className="flex max-w-md gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await send("/api/hr/departments", "POST", { name })) {
            setName("");
            toast.success("تمت الإضافة");
            router.refresh();
          }
        }}
      >
        <Input placeholder="اسم القسم" value={name} onChange={(e) => setName(e.target.value)} required />
        <Button type="submit"><Plus /> إضافة</Button>
      </form>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {departments.map((d) => (
          <Card key={d.id}>
            <CardContent className="flex items-center justify-between gap-2 py-3">
              <div>
                <p className="font-medium">{d.name}</p>
                <p className="text-xs text-muted-foreground">{d.members} مستخدم</p>
              </div>
              <div>
                <Button size="icon" variant="ghost" aria-label="تعديل" onClick={async () => {
                  const n = prompt("الاسم الجديد", d.name);
                  if (n && n !== d.name && (await send(`/api/hr/departments/${d.id}`, "PATCH", { name: n }))) router.refresh();
                }}><Pencil /></Button>
                <Button size="icon" variant="ghost" aria-label="حذف" onClick={async () => {
                  if (confirm(`حذف قسم «${d.name}»؟ سيصبح أعضاؤه بدون قسم.`) && (await send(`/api/hr/departments/${d.id}`, "DELETE"))) router.refresh();
                }}><Trash2 /></Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
