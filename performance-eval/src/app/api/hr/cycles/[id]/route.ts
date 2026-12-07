import { api, body, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";
import { cycleFields } from "@/lib/cycle-fields";

const STATUSES = ["draft", "open", "closed"];

export const PATCH = api<{ id: string }>(async ({ db, req, params }) => {
  const id = uuid(params.id);
  const b = await body<Record<string, unknown>>(req);
  if (b.status !== undefined && Object.keys(b).length === 1) {
    if (!STATUSES.includes(String(b.status))) throw new HttpError(400, "الحالة غير صالحة");
    const r = await db.query(`update pe.cycles set status = $2 where id = $1`, [id, b.status]);
    if (!r.rowCount) throw new HttpError(403, "غير مصرح");
    return { ok: true };
  }
  const f = cycleFields(b);
  const r = await db.query(
    `update pe.cycles set name = $2, kind = $3, start_date = $4, end_date = $5, manager_weight = $6, hr_weight = $7 where id = $1`,
    [id, f.name, f.kind, f.start, f.end, f.mw, f.hw],
  );
  if (!r.rowCount) throw new HttpError(403, "غير مصرح");
  return { ok: true };
}, { roles: ["hr"] });

export const DELETE = api<{ id: string }>(async ({ db, params }) => {
  const id = uuid(params.id);
  const { rows } = await db.query(`select count(*)::int n from pe.evaluations where cycle_id = $1`, [id]);
  if (rows[0].n > 0) throw new HttpError(409, "لا يمكن حذف دورة فيها تقييمات؛ أغلقها بدلاً من ذلك");
  await db.query(`delete from pe.cycles where id = $1`, [id]);
  return { ok: true };
}, { roles: ["hr"] });
