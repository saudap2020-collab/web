"use client";

import Link from "next/link";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage } from "@/components/form-message";
import { createClient } from "@/lib/supabase/client";
import { translateAuthError } from "@/lib/auth-errors";

export default function ForgotPasswordPage() {
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email")).trim();
    setLoading(true);
    setError(null);
    const { error } = await createClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
    });
    setLoading(false);
    if (error) setError(translateAuthError(error.message));
    else setSent(true);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">نسيت كلمة المرور</CardTitle>
        <CardDescription>اكتب إيميلك ونرسل لك رابط لتعيين كلمة مرور جديدة</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="grid gap-4">
          <FormMessage>{error}</FormMessage>
          <FormMessage type="success">{sent && "إذا كان الإيميل مسجّل عندنا، بيوصلك رابط خلال دقائق."}</FormMessage>
          <div className="grid gap-2">
            <Label htmlFor="email">الإيميل</Label>
            <Input id="email" name="email" type="email" dir="ltr" autoComplete="email" required />
          </div>
        </CardContent>
        <CardFooter className="mt-6 flex-col gap-3">
          <Button type="submit" className="w-full" disabled={loading}>
            {loading && <Loader2 className="animate-spin" />}
            إرسال الرابط
          </Button>
          <Link href="/login" className="text-sm text-primary hover:underline">
            رجوع لتسجيل الدخول
          </Link>
        </CardFooter>
      </form>
    </Card>
  );
}
