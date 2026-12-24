"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { send } from "@/lib/client";

export function SettingsForm({ idle }: { idle: number }) {
  const router = useRouter();
  const [minutes, setMinutes] = useState(String(idle));
  return (
      <Card>
        <CardHeader><CardTitle>الأمان</CardTitle></CardHeader>
        <CardContent className="pb-5">
          <form className="flex flex-wrap items-end gap-3" onSubmit={async (e) => {
            e.preventDefault();
            if (await send("/api/hr/settings", "PUT", { idle_timeout_minutes: Number(minutes) })) { toast.success("تم الحفظ"); router.refresh(); }
          }}>
            <div className="space-y-1">
              <Label htmlFor="idle">تسجيل خروج تلقائي بعد خمول (دقيقة)</Label>
              <Input id="idle" type="number" min={5} max={240} dir="ltr" className="w-32" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </div>
            <Button type="submit">حفظ</Button>
          </form>
        </CardContent>
      </Card>
  );
}
