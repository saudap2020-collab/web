"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage } from "@/components/form-message";
import { createClient } from "@/lib/supabase/client";
import { translateAuthError } from "@/lib/auth-errors";

export default function SignupPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const fullName = String(form.get("full_name")).trim();
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    if (password !== String(form.get("confirm"))) {
      setError("كلمتا المرور غير متطابقتين");
      return;
    }
    if (password.length < 8) {
      setError("كلمة المرور لازم تكون 8 أحرف على الأقل");
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error } = await createClient().auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    setLoading(false);
    if (error) {
      setError(translateAuthError(error.message));
      return;
    }
    if (data.session) {
      // بدون تأكيد إيميل: الـ middleware يوجّهه للوحة أو لصفحة الانتظار
      router.replace("/dashboard");
      router.refresh();
    } else {
      setSentTo(email);
    }
  }

  if (sentTo) {
    return (
      <Card>
        <CardHeader className="justify-items-center text-center">
          <MailCheck className="size-10 text-primary" />
          <CardTitle className="text-xl">تحقق من بريدك</CardTitle>
          <CardDescription>
            أرسلنا رابط تأكيد إلى <span dir="ltr" className="font-medium text-foreground">{sentTo}</span>. بعد التأكيد
            يحتاج حسابك موافقة المدير.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">حساب جديد</CardTitle>
        <CardDescription>بعد التسجيل يراجع المدير حسابك ويفعّله</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="grid gap-4">
          <FormMessage>{error}</FormMessage>
          <div className="grid gap-2">
            <Label htmlFor="full_name">الاسم الكامل</Label>
            <Input id="full_name" name="full_name" autoComplete="name" required maxLength={120} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="email">الإيميل</Label>
            <Input id="email" name="email" type="email" dir="ltr" autoComplete="email" required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password">كلمة المرور</Label>
            <Input id="password" name="password" type="password" dir="ltr" autoComplete="new-password" minLength={8} required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="confirm">تأكيد كلمة المرور</Label>
            <Input id="confirm" name="confirm" type="password" dir="ltr" autoComplete="new-password" minLength={8} required />
          </div>
        </CardContent>
        <CardFooter className="mt-6 flex-col gap-3">
          <Button type="submit" className="w-full" disabled={loading}>
            {loading && <Loader2 className="animate-spin" />}
            إنشاء الحساب
          </Button>
          <p className="text-sm text-muted-foreground">
            عندك حساب؟{" "}
            <Link href="/login" className="text-primary hover:underline">
              سجّل دخول
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
