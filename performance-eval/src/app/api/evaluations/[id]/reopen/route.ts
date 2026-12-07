import { api, uuid } from "@/lib/api";

// إرجاع تقييم مُرسل إلى مسودة (HR فقط والدورة مفتوحة) — مسجّل في سجل العمليات
export const POST = api<{ id: string }>(async ({ db, params }) => {
  await db.query("select pe.hr_reopen_evaluation($1)", [uuid(params.id)]);
  return { ok: true };
}, { roles: ["hr"] });
