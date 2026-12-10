import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-2xl font-bold">الصفحة غير موجودة</h1>
      <Link href="/dashboard" className="text-primary underline underline-offset-4">الرجوع للوحة</Link>
    </main>
  );
}
