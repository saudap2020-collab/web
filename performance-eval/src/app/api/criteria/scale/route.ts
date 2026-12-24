import { api, body, num, str } from "@/lib/api";
import { HttpError } from "@/lib/db";

export const PUT = api(async ({ db, req }) => {
  const b = await body<{ scale?: { min_score: number; label: string; description?: string }[] }>(req);
  const scale = Array.isArray(b.scale) ? b.scale : [];
  if (scale.length < 2 || scale.length > 10) throw new HttpError(400, "السلّم لازم يكون من 2 إلى 10 مستويات");
  const rows = scale.map((s) => ({ min: num(s.min_score, "الحد الأدنى", 0, 100), label: str(s.label, "التقدير", { max: 60 }), desc: str(s.description, "الوصف", { max: 300, optional: true }) }));
  if (!rows.some((r) => r.min === 0)) throw new HttpError(400, "لازم يكون فيه مستوى يبدأ من 0");
  if (new Set(rows.map((r) => r.min)).size !== rows.length) throw new HttpError(400, "الحدود الدنيا مكررة");
  await db.query(`delete from pe.rating_scale`);
  for (const r of rows) await db.query(`insert into pe.rating_scale (min_score, label, description) values ($1, $2, $3)`, [r.min, r.label, r.desc]);
  return { ok: true };
}, { need: "criteria" });
