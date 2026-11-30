"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage } from "@/components/form-message";
import { createClient } from "@/lib/supabase/client";
import { safeNext, translateAuthError } from "@/lib/auth-errors";

export function LoginForm() {
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(params.get("error"));
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setLoading(true);
    setError(null);
    const timeout = new Promise<{ error: Error }>((resolve) =>
      setTimeout(() => resolve({ error: new Error("fetch timeout") }), 15_000),
    );
    const { error } = await Promise.race([
      createClient().auth.signInWithPassword({
        email: String(form.get("email")).trim(),
        password: String(form.get("password")),
      }),
      timeout,
    ]);
    if (error) {
      setError(translateAuthError(error.message));
      setLoading(false);
      return;
    }
    window.location.assign(safeNext(params.get("next")));
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">تسجيل الدخول</CardTitle>
        <CardDescription>أهلاً فيك من جديد 👋</CardDescription>
      </CardHeader>
      <form onSubmit={onSubmit}>
        <CardContent className="grid gap-4">
          <FormMessage>{error}</FormMessage>
          <div className="grid gap-2">
            <Label htmlFor="email">الإيميل</Label>
            <Input id="email" name="email" type="email" dir="ltr" autoComplete="email" required />
          </div>
          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">كلمة المرور</Label>
              <Link href="/forgot-password" className="text-xs text-primary hover:underline">
                نسيت كلمة المرور؟
              </Link>
            </div>
            <Input id="password" name="password" type="password" dir="ltr" autoComplete="current-password" required />
          </div>
        </CardContent>
        <CardFooter className="mt-6 flex-col gap-3">
          <Button type="submit" className="w-full" disabled={loading}>
            {loading && <Loader2 className="animate-spin" />}
            دخول
          </Button>
          <p className="text-sm text-muted-foreground">
            ما عندك حساب؟{" "}
            <Link href="/signup" className="text-primary hover:underline">
              سجّل الآن
            </Link>
          </p>
        </CardFooter>
      </form>
    </Card>
  );
}
