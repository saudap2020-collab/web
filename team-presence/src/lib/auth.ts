import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

/** المستخدم الحالي وملفه — يُحسب مرة واحدة لكل طلب */
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
  return (data as Profile | null) ?? null;
});

/** لصفحات التطبيق: يتطلب مستخدماً نشطاً */
export async function requireActiveUser(): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.status === "pending") redirect("/pending");
  if (profile.status === "disabled") redirect("/disabled");
  return profile;
}

/** لصفحات الأدمن (حماية على مستوى السيرفر، مستقلة عن الـ middleware) */
export async function requireAdminPage(): Promise<Profile> {
  const profile = await requireActiveUser();
  if (profile.role !== "admin") notFound();
  return profile;
}

/** لـ Server Actions و Route Handlers: يرمي خطأ بدل التحويل */
export async function assertAdmin(): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile || profile.status !== "active" || profile.role !== "admin") {
    throw new Error("غير مصرّح: هذه العملية للمدير فقط");
  }
  return profile;
}
