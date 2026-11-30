"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import type { UserRole } from "@/lib/types";

/**
 * كل العمليات هنا تعمل على السيرفر فقط. أول خطوة دائماً assertAdmin()
 * (تتحقق من الجلسة ومن جدول profiles)، وبعدها فقط نستخدم مفتاح service role.
 */

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAN_FOREVER = "876000h"; // ~100 سنة

function fail(e: unknown): ActionResult {
  const msg = e instanceof Error ? e.message : String(e);
  return { ok: false, error: msg };
}

function validId(id: unknown): string {
  if (typeof id !== "string" || !UUID_RE.test(id)) throw new Error("معرّف مستخدم غير صالح");
  return id;
}

function validRole(role: unknown): UserRole {
  if (role !== "admin" && role !== "employee") throw new Error("دور غير صالح");
  return role;
}

function done(message?: string): ActionResult {
  revalidatePath("/admin/users");
  revalidatePath("/dashboard");
  return { ok: true, message };
}

export async function approveUser(userId: string): Promise<ActionResult> {
  try {
    await assertAdmin();
    const id = validId(userId);
    const admin = createAdminClient();
    const { error } = await admin.from("profiles").update({ status: "active" }).eq("id", id).eq("status", "pending");
    if (error) throw error;
    return done("تمت الموافقة على الحساب");
  } catch (e) {
    return fail(e);
  }
}

/** الرفض = تعطيل الحساب (يقدر الأدمن يحذفه بعدها أو يعيد تفعيله) */
export async function rejectUser(userId: string): Promise<ActionResult> {
  try {
    await assertAdmin();
    const id = validId(userId);
    const admin = createAdminClient();
    const { error } = await admin.from("profiles").update({ status: "disabled" }).eq("id", id).eq("status", "pending");
    if (error) throw error;
    await admin.auth.admin.updateUserById(id, { ban_duration: BAN_FOREVER });
    return done("تم رفض الحساب");
  } catch (e) {
    return fail(e);
  }
}

export async function setUserDisabled(userId: string, disabled: boolean): Promise<ActionResult> {
  try {
    const me = await assertAdmin();
    const id = validId(userId);
    if (id === me.id) throw new Error("ما تقدر تعطّل حسابك بنفسك");
    const admin = createAdminClient();
    const { error } = await admin
      .from("profiles")
      .update({ status: disabled ? "disabled" : "active" })
      .eq("id", id);
    if (error) throw error;
    // الحظر في Auth يمنع تسجيل الدخول وتجديد التوكن نهائياً
    const { error: banErr } = await admin.auth.admin.updateUserById(id, {
      ban_duration: disabled ? BAN_FOREVER : "none",
    });
    if (banErr) throw banErr;
    if (disabled) {
      // إغلاق أي جلسة عمل مفتوحة له
      const now = new Date().toISOString();
      const { data: open } = await admin
        .from("work_sessions")
        .update({ ended_at: now, ended_reason: "admin_edit", edited_by: me.id, edited_at: now })
        .eq("user_id", id)
        .is("ended_at", null)
        .select("id");
      for (const s of open ?? []) {
        await admin.from("status_periods").update({ ended_at: now }).eq("session_id", s.id).is("ended_at", null);
      }
    }
    return done(disabled ? "تم تعطيل الحساب" : "تم تفعيل الحساب");
  } catch (e) {
    return fail(e);
  }
}

export async function updateUser(input: { id: string; full_name: string; role: string }): Promise<ActionResult> {
  try {
    const me = await assertAdmin();
    const id = validId(input.id);
    const role = validRole(input.role);
    const fullName = String(input.full_name ?? "").trim().slice(0, 120);
    if (!fullName) throw new Error("الاسم مطلوب");
    if (id === me.id && role !== "admin") throw new Error("ما تقدر تشيل صلاحية المدير عن نفسك");
    const admin = createAdminClient();
    const { error } = await admin.from("profiles").update({ full_name: fullName, role }).eq("id", id);
    if (error) throw error;
    return done("تم حفظ التعديلات");
  } catch (e) {
    return fail(e);
  }
}

export async function deleteUser(userId: string): Promise<ActionResult> {
  try {
    const me = await assertAdmin();
    const id = validId(userId);
    if (id === me.id) throw new Error("ما تقدر تحذف حسابك بنفسك");
    const admin = createAdminClient();
    // حذف المستخدم من Auth يحذف profile وجلساته (on delete cascade)
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) throw error;
    return done("تم حذف المستخدم");
  } catch (e) {
    return fail(e);
  }
}

export async function inviteUser(input: { email: string; full_name: string; role: string }): Promise<ActionResult> {
  try {
    await assertAdmin();
    const email = String(input.email ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("الإيميل غير صحيح");
    const fullName = String(input.full_name ?? "").trim().slice(0, 120);
    const role = validRole(input.role);
    const admin = createAdminClient();

    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName },
      redirectTo: `${siteUrl()}/auth/callback?next=/reset-password`,
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) throw new Error("هذا الإيميل مسجّل من قبل");
      throw error;
    }
    // المدعو من الأدمن لا يحتاج موافقة
    const { error: upErr } = await admin
      .from("profiles")
      .update({ status: "active", role, ...(fullName ? { full_name: fullName } : {}) })
      .eq("id", data.user.id);
    if (upErr) throw upErr;
    return done(`تم إرسال الدعوة إلى ${email}`);
  } catch (e) {
    return fail(e);
  }
}
