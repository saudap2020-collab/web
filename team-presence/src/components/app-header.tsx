"use client";

import { useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Clock, LayoutGrid, LogOut, ShieldCheck, UserCog, Users } from "lucide-react";
import { Brand } from "@/components/brand";
import { StatusPicker } from "@/components/status-picker";
import { WorkTimer } from "@/components/work-timer";
import { UserAvatar } from "@/components/user-avatar";
import { usePresence } from "@/components/providers/presence-provider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface Me {
  id: string;
  full_name: string;
  avatar_url: string | null;
  role: "admin" | "employee";
}

export function AppHeader({ me }: { me: Me }) {
  const pathname = usePathname();
  const { status, connection } = usePresence();
  const signOutForm = useRef<HTMLFormElement>(null);

  const links = [
    { href: "/dashboard", label: "لوحة الفريق", icon: LayoutGrid },
    { href: "/me/hours", label: "ساعاتي", icon: Clock },
    ...(me.role === "admin"
      ? [
          { href: "/admin/users", label: "المستخدمين", icon: Users },
          { href: "/admin/reports", label: "التقارير", icon: BarChart3 },
        ]
      : []),
  ];

  return (
    <header className="sticky top-0 z-40 border-b bg-card/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4">
        <Brand />
        <nav className="hidden items-center gap-1 md:flex">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
                pathname.startsWith(l.href) && "bg-accent font-medium text-foreground",
              )}
            >
              <l.icon className="size-4" />
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ms-auto flex items-center gap-2">
          <WorkTimer />
          <div className="hidden sm:block">
            <StatusPicker />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="user-menu">
              <UserAvatar
                id={me.id}
                name={me.full_name}
                url={me.avatar_url}
                status={connection === "offline" ? "offline" : status}
                size="sm"
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="grid">
                <span className="truncate">{me.full_name}</span>
                <span className="flex items-center gap-1 text-xs font-normal text-muted-foreground">
                  {me.role === "admin" ? (
                    <>
                      <ShieldCheck className="size-3" /> مدير
                    </>
                  ) : (
                    "موظف"
                  )}
                </span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/me/profile">
                  <UserCog /> ملفي الشخصي
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/privacy">
                  <ShieldCheck /> وش اللي نتابعه
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                data-testid="sign-out"
                onSelect={() => signOutForm.current?.requestSubmit()}
              >
                <LogOut /> تسجيل الخروج
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {/* النموذج خارج القائمة: القائمة تنغلق (وتنحذف من الصفحة) قبل ما يوصل الإرسال */}
          <form ref={signOutForm} action="/auth/signout" method="post" hidden />
        </div>
      </div>
      {/* شريط الجوال */}
      <div className="flex items-center gap-1 overflow-x-auto border-t px-2 py-1.5 md:hidden">
        <div className="sm:hidden">
          <StatusPicker />
        </div>
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className={cn(
              "flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-sm text-muted-foreground",
              pathname.startsWith(l.href) && "bg-accent font-medium text-foreground",
            )}
          >
            <l.icon className="size-4" />
            {l.label}
          </Link>
        ))}
      </div>
    </header>
  );
}
