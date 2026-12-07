import { api, body, optUuid } from "@/lib/api";
import { cycleFields } from "@/lib/cycle-fields";

// إنشاء دورة، مع نسخ الأسئلة من دورة سابقة (اختياري)
export const POST = api(async ({ db, req }) => {
  const b = await body<Record<string, unknown>>(req);
  const f = cycleFields(b);
  const copyFrom = optUuid(b.copy_from, "الدورة المصدر");
  const { rows } = await db.query(
    `insert into pe.cycles (name, kind, start_date, end_date, manager_weight, hr_weight, status)
     values ($1, $2, $3, $4, $5, $6, 'draft') returning id`,
    [f.name, f.kind, f.start, f.end, f.mw, f.hw],
  );
  if (copyFrom) {
    await db.query(
      `insert into pe.questions (cycle_id, type, text, weight, sort_order)
       select $1, type, text, weight, sort_order from pe.questions where cycle_id = $2 and is_active`,
      [rows[0].id, copyFrom],
    );
  }
  return { id: rows[0].id };
}, { roles: ["hr"] });
