"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PasswordForm() {
  const [pending, setPending] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        if (fd.get("new") !== fd.get("confirm")) return toast.error("كلمتا المرور غير متطابقتين");
        setPending(true);
        const res = await fetch("/api/auth/password", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ old: fd.get("old"), new: fd.get("new") }),
        });
        const j = await res.json().catch(() => ({}));
        setPending(false);
        if (!res.ok) return toast.error(j.error ?? "تعذر التغيير");
        form.reset();
        toast.success("تم تغيير كلمة المرور");
      }}
    >
      <div className="space-y-1"><Label htmlFor="old">الحالية</Label><Input id="old" name="old" type="password" dir="ltr" required autoComplete="current-password" /></div>
      <div className="space-y-1"><Label htmlFor="new">الجديدة (8 خانات على الأقل، حروف وأرقام)</Label><Input id="new" name="new" type="password" dir="ltr" required minLength={8} autoComplete="new-password" /></div>
      <div className="space-y-1"><Label htmlFor="confirm">تأكيد الجديدة</Label><Input id="confirm" name="confirm" type="password" dir="ltr" required minLength={8} autoComplete="new-password" /></div>
      <Button type="submit" disabled={pending}>{pending ? "…" : "حفظ"}</Button>
    </form>
  );
}
