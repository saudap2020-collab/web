import { api, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";
import { parseTemplate } from "@/lib/excel";
import type { EvalType } from "@/lib/labels";

/**
 * استيراد الأسئلة والأوزان وسلّم التقديرات من ملف إكسل.
 * ?dryRun=1 للمعاينة فقط بدون حفظ.
 * الأقسام الموجودة في الملف تستبدل أسئلة نفس النوع في الدورة (السؤال الذي عليه إجابات يُعطَّل بدلاً من حذفه).
 */
export const POST = api<{ id: string }>(async ({ db, req, params }) => {
  const cycleId = uuid(params.id);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "أرفق ملف إكسل");
  if (file.size > 5 * 1024 * 1024) throw new HttpError(400, "حجم الملف أكبر من 5MB");
  if (!/\.xlsx$/i.test(file.name)) throw new HttpError(400, "الملف لازم يكون بصيغة xlsx");

  let parsed;
  try {
    parsed = await parseTemplate(await file.arrayBuffer());
  } catch {
    throw new HttpError(400, "تعذر قراءة ملف الإكسل");
  }
  const types = Object.keys(parsed.groups) as EvalType[];
  if (types.length === 0) throw new HttpError(400, "لم يتم العثور على أقسام أسئلة في الملف (مثل «تقييم المدير المباشر (90%)»)");

  const mw = parsed.groups.manager_to_employee?.weight ?? null;
  const hw = parsed.groups.hr_to_employee?.weight ?? null;
  const weights = mw !== null && hw !== null && Math.abs(mw + hw - 100) < 0.001 ? { mw, hw } : null;
  if (mw !== null && hw !== null && !weights) parsed.warnings.push(`وزن المدير (${mw}%) + وزن HR (${hw}%) لا يساوي 100% — لم تُحدَّث أوزان المجموعات`);

  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  if (!dryRun) {
    const { rows } = await db.query(`select status from pe.cycles where id = $1`, [cycleId]);
    if (!rows[0]) throw new HttpError(403, "غير مصرح");
    if (rows[0].status === "closed") throw new HttpError(409, "الدورة مغلقة، لا يمكن تعديل الأسئلة");
    for (const t of types) {
      await db.query(
        `delete from pe.questions q where q.cycle_id = $1 and q.type = $2 and not exists (select 1 from pe.answers a where a.question_id = q.id)`,
        [cycleId, t],
      );
      await db.query(`update pe.questions set is_active = false where cycle_id = $1 and type = $2 and is_active`, [cycleId, t]);
      let i = 1;
      for (const q of parsed.groups[t]!.questions) {
        await db.query(`insert into pe.questions (cycle_id, type, text, weight, sort_order, target_level) values ($1, $2, $3, $4, $5, $6)`, [cycleId, t, q.text, q.weight, i++, q.level ?? null]);
      }
    }
    if (weights) await db.query(`update pe.cycles set manager_weight = $2, hr_weight = $3 where id = $1`, [cycleId, weights.mw, weights.hw]);
    if (parsed.scale.length >= 2) {
      await db.query(`delete from pe.rating_scale`);
      for (const s of parsed.scale) {
        await db.query(`insert into pe.rating_scale (min_score, label, description) values ($1, $2, $3)`, [s.min_score, s.label, s.description]);
      }
    }
  }
  return { dryRun, groups: parsed.groups, scale: parsed.scale, weights, warnings: parsed.warnings };
}, { need: "criteria" });
