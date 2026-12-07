import { api, body, str, uuid } from "@/lib/api";

export const PATCH = api<{ id: string }>(async ({ db, req, params }) => {
  const b = await body<{ name?: string }>(req);
  await db.query(`update pe.departments set name = $2 where id = $1`, [uuid(params.id), str(b.name, "اسم القسم", { max: 120 })]);
  return { ok: true };
}, { roles: ["hr"] });

export const DELETE = api<{ id: string }>(async ({ db, params }) => {
  await db.query(`delete from pe.departments where id = $1`, [uuid(params.id)]);
  return { ok: true };
}, { roles: ["hr"] });
