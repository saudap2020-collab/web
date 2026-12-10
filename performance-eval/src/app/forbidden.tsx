import Link from "next/link";
import { ShieldX } from "lucide-react";

export default function Forbidden() {
  return (
    <main className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <ShieldX className="size-12 text-destructive" />
      <h1 className="text-2xl font-bold">403 — غير مصرح</h1>
      <p className="text-muted-foreground">ما عندك صلاحية لعرض هذه الصفحة أو البيانات.</p>
      <Link href="/dashboard" className="text-primary underline underline-offset-4">الرجوع للوحة</Link>
    </main>
  );
}
