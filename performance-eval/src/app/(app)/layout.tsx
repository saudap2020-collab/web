import Link from "next/link";
import { currentUser } from "@/lib/session";
import { LEVEL_LABEL } from "@/lib/labels";
import { IdleLogout } from "@/components/idle-logout";
import { LogoutButton, NavLinks } from "@/components/nav";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await currentUser();
  const links = [
    { href: "/dashboard", label: "لوحتي" },
    { href: "/evaluations", label: "تقييماتي" },
    ...(me.can_manage_criteria ? [{ href: "/criteria", label: "البنود والأوزان" }] : []),
    ...(me.is_hr
      ? [
          { href: "/hr/reports", label: "النتائج والتقارير" },
          { href: "/hr/evaluations", label: "جميع التقييمات" },
          { href: "/hr/users", label: "المستخدمون والأقسام" },
          { href: "/hr/cycles", label: "دورات التقييم" },
          { href: "/hr/audit", label: "سجل العمليات" },
          { href: "/hr/settings", label: "الإعدادات" },
        ]
      : []),
  ];
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b bg-card/90 backdrop-blur print:hidden">
        <div className="mx-auto max-w-6xl space-y-2 px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <Link href="/dashboard" className="flex items-center gap-2 font-bold">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <svg viewBox="0 0 32 32" className="size-5"><path d="M9 21l5-6 4 3 5-8" stroke="currentColor" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </span>
              <span className="hidden sm:inline">تقييم الأداء الوظيفي</span>
            </Link>
            <div className="flex items-center gap-2 text-sm">
              <Link href="/account" className="text-end leading-tight hover:underline">
                <span className="block font-medium">{me.full_name}</span>
                <span className="block text-xs text-muted-foreground">{LEVEL_LABEL[me.level]}{me.is_hr ? " · الموارد البشرية" : ""}</span>
              </Link>
              <LogoutButton />
            </div>
          </div>
          <NavLinks links={links} />
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
      <IdleLogout minutes={me.idle_minutes} />
    </div>
  );
}
