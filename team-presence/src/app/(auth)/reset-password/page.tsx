"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage } from "@/components/form-message";
import { createClient } from "@/lib/supabase/client";
import { translateAuthError } from "@/lib/auth-errors";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const password = String(form.get("password"));
    if (password.length < 8) return setError("كلمة المرور لازم تكون 8 أحرف على الأقل");
    if (password !== String(form.get("confirm"))) return setError("كلمتا المرور غير متطابقتين");
    setLoading(true);
    setError(null);
    const { error } = await createClient().auth.updateUser({ password });
    setLoading(false);
    if (error) return setError(translateAuthError(error.message));
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">تعيين كلمة مرور جديدة</CardTitle>
        <CardDescription>اختر كلمة مرور قوية (8 أحرف على الأقل)</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="grid gap-4">
          <FormMessage>{error}</FormMessage>
          <div className="grid gap-2">
            <Label htmlFor="password">كلمة المرور الجديدة</Label>
            <Input id="password" name="password" type="password" dir="ltr" autoComplete="new-password" minLength={8} required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="confirm">تأكيد كلمة المرور</Label>
            <Input id="confirm" name="confirm" type="password" dir="ltr" autoComplete="new-password" minLength={8} required />
          </div>
        </CardContent>
        <CardFooter className="mt-6">
          <Button type="submit" className="w-full" disabled={loading}>
            {loading && <Loader2 className="animate-spin" />}
            حفظ كلمة المرور
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
