import Link from "next/link";
import { Brand } from "@/components/brand";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-gradient-to-b from-accent/60 to-background p-4">
      <Brand href="/login" className="text-2xl" />
      <div className="w-full max-w-sm">{children}</div>
      <Link href="/privacy" className="text-xs text-muted-foreground underline-offset-4 hover:underline">
        وش اللي نتابعه عنك؟
      </Link>
    </div>
  );
}
