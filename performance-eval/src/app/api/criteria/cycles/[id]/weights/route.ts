import { api, body, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";
import { weightFields } from "@/lib/cycle-fields";

// أوزان المجموعات في النتيجة النهائية (مدير X% + HR Y%) — لصاحب صلاحية البنود والأوزان فقط
export const PUT = api<{ id: string }>(async ({ db, req, params }) => {
  const { mw, hw } = weightFields(await body<Record<string, unknown>>(req));
  const r = await db.query(`update pe.cycles set manager_weight = $2, hr_weight = $3 where id = $1`, [uuid(params.id), mw, hw]);
  if (!r.rowCount) throw new HttpError(403, "غير مصرح");
  return { ok: true };
}, { need: "criteria" });
