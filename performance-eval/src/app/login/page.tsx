import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "تسجيل الدخول" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ expired?: string; idle?: string }> }) {
  const sp = await searchParams;
  const notice = sp.idle ? "تم تسجيل خروجك تلقائياً بسبب عدم النشاط." : sp.expired ? "انتهت الجلسة، سجّل الدخول من جديد." : null;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-primary/10 to-background p-4">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <svg viewBox="0 0 32 32" className="size-7"><path d="M9 21l5-6 4 3 5-8" stroke="currentColor" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </div>
          <h1 className="text-xl font-bold">نظام تقييم الأداء الوظيفي</h1>
          <p className="mt-1 text-sm text-muted-foreground">سجّل الدخول بحسابك</p>
        </div>
        {notice && <p className="mb-4 rounded-md bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">{notice}</p>}
        <LoginForm />
      </div>
    </main>
  );
}
