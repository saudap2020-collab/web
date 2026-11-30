import { requireAdminPage } from "@/lib/auth";

/** حماية على مستوى السيرفر لكل صفحات /admin (إضافة للـ middleware) */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdminPage();
  return <>{children}</>;
}
