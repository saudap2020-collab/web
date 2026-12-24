import { api, body, optUuid } from "@/lib/api";
import { cycleFields } from "@/lib/cycle-fields";

// إنشاء دورة، مع نسخ البنود وأوزانها من دورة سابقة (اختياري).
// الأوزان تُعدَّل فقط من صفحة «البنود والأوزان» لصاحب الصلاحية.
export const POST = api(async ({ db, req }) => {
  const b = await body<Record<string, unknown>>(req);
  const f = cycleFields(b);
  const copyFrom = optUuid(b.copy_from, "الدورة المصدر");
  const { rows } = await db.query(
    `insert into pe.cycles (name, kind, start_date, end_date, status) values ($1, $2, $3, $4, 'draft') returning id`,
    [f.name, f.kind, f.start, f.end],
  );
  if (copyFrom) await db.query(`select pe.copy_cycle_questions($1, $2)`, [rows[0].id, copyFrom]);
  return { id: rows[0].id };
}, { need: "hr" });
