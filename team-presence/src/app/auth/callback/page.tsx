"use client";

import { useEffect, useRef, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { safeNext, translateAuthError } from "@/lib/auth-errors";

/**
 * يستقبل روابط الإيميل (تأكيد التسجيل، الدعوة، استعادة كلمة المرور) بالصيغتين:
 *  - ?code=...           (PKCE)
 *  - #access_token=...   (الروابط المرسلة من السيرفر مثل الدعوات)
 */
function Callback() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);

  useEffect(() => {
    if (done.current) return;
    done.current = true;
    // نقرأ الـ hash قبل إنشاء العميل (العميل ينظّف الرابط)
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const supabase = createClient();
    const type = hash.get("type") ?? params.get("type");
    const fallback = type === "invite" || type === "recovery" ? "/reset-password" : "/dashboard";
    const next = safeNext(params.get("next"), fallback);

    (async () => {
      const errDesc = params.get("error_description") ?? hash.get("error_description");
      if (errDesc) throw new Error(errDesc);

      const accessToken = hash.get("access_token");
      const refreshToken = hash.get("refresh_token");
      if (accessToken && refreshToken) {
        // روابط مرسلة من السيرفر (مثل الدعوات) تجي بالتوكن في الـ hash — لها الأولوية
        // حتى لو كان فيه شخص ثاني مسجّل دخول في نفس المتصفح
        const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
        if (error) throw error;
      } else {
        // عميل Supabase يبدّل ?code= تلقائياً عند التحميل (PKCE)، و getSession ينتظر انتهاءه
        const { data } = await supabase.auth.getSession();
        if (!data.session) {
          const code = params.get("code");
          if (!code) throw new Error("invalid token");
          const { error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
        }
      }
      router.replace(next);
      router.refresh();
    })().catch((e: Error) => setError(translateAuthError(e.message)));
  }, [params, router]);

  if (error) {
    return (
      <div className="grid gap-3 text-center">
        <p className="text-destructive">{error}</p>
        <Link href="/login" className="text-primary hover:underline">
          رجوع لتسجيل الدخول
        </Link>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-center gap-2 text-muted-foreground">
      <Loader2 className="size-5 animate-spin" /> جاري التحقق…
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <Suspense>
        <Callback />
      </Suspense>
    </div>
  );
}
