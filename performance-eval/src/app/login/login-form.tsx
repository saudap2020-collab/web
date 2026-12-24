"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function LoginForm() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") }),
    }).catch(() => null);
    if (!res) {
      setError("تعذر الاتصال بالسيرفر — تحقق من الإنترنت");
      setPending(false);
      return;
    }
    if (res.ok) {
      window.location.assign("/dashboard");
      return;
    }
    const j = await res.json().catch(() => ({}));
    setError(j.error ?? (res.status === 504 ? "انتهت مهلة الاتصال بقاعدة البيانات (504) — تأكد أن مشروع Supabase يعمل وأن DATABASE_URL يستخدم Transaction pooler منفذ 6543" : `تعذر تسجيل الدخول (خطأ في السيرفر ${res.status})`));
    setPending(false);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="email">البريد الإلكتروني</Label>
        <Input id="email" name="email" type="email" dir="ltr" autoComplete="username" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">كلمة المرور</Label>
        <Input id="password" name="password" type="password" dir="ltr" autoComplete="current-password" required />
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "جارٍ الدخول…" : "دخول"}
      </Button>
    </form>
  );
}
