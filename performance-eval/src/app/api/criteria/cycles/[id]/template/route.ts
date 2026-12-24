import { api, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";
import { buildTemplate } from "@/lib/excel";
import { getScale } from "@/lib/queries";

export const GET = api<{ id: string }>(async ({ db, params }) => {
  const id = uuid(params.id);
  const c = await db.query(`select name, manager_weight, hr_weight from pe.cycles where id = $1`, [id]);
  if (!c.rows[0]) throw new HttpError(403, "غير مصرح");
  const q = await db.query(`select type, text, weight, target_level from pe.questions where cycle_id = $1 and is_active order by type, target_level nulls first, sort_order`, [id]);
  const buf = await buildTemplate({
    cycleName: c.rows[0].name, managerWeight: Number(c.rows[0].manager_weight), hrWeight: Number(c.rows[0].hr_weight),
    questions: q.rows.map((r) => ({ ...r, weight: Number(r.weight) })), scale: await getScale(db),
  });
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="questions.xlsx"; filename*=UTF-8''${encodeURIComponent(`أسئلة ${c.rows[0].name}.xlsx`)}`,
      "cache-control": "no-store",
    },
  });
}, { need: "criteria" });
