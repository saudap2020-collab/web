"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fromZonedInputValue } from "@/lib/time";
import type { ActionResult } from "@/app/(app)/admin/users/actions";

/**
 * تعديل جلسة من الأدمن. نستخدم عميل المستخدم (وليس service role)
 * حتى تسجّل الدالة admin_edit_session هوية الأدمن (auth.uid) في edited_by.
 */
export async function editSession(input: {
  id: string;
  started_at: string;
  ended_at: string | null;
  note?: string;
}): Promise<ActionResult> {
  try {
    await assertAdmin();
    const start = fromZonedInputValue(input.started_at);
    if (!start) throw new Error("وقت البداية غير صالح");
    const end = input.ended_at ? fromZonedInputValue(input.ended_at) : null;
    if (input.ended_at && !end) throw new Error("وقت النهاية غير صالح");

    const supabase = await createClient();
    const { error } = await supabase.rpc("admin_edit_session", {
      p_session_id: input.id,
      p_started_at: start.toISOString(),
      p_ended_at: end ? end.toISOString() : null,
      p_note: input.note ?? null,
    });
    if (error) throw new Error(error.message);
    revalidatePath("/admin/reports");
    return { ok: true, message: "تم تعديل الجلسة" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
