import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireActiveUser } from "@/lib/auth";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "ملفي الشخصي" };

export default async function ProfilePage() {
  const me = await requireActiveUser();
  return (
    <>
      <PageHeader title="ملفي الشخصي" description="الاسم والصورة يظهرون لكل الفريق في لوحة الحالة" />
      <ProfileForm me={{ id: me.id, full_name: me.full_name, avatar_url: me.avatar_url, email: me.email }} />
    </>
  );
}
