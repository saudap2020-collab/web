import { api, body, str } from "@/lib/api";

export const POST = api(async ({ db, req }) => {
  const b = await body<{ name?: string }>(req);
  const { rows } = await db.query(`insert into pe.departments (name) values ($1) returning id`, [str(b.name, "اسم القسم", { max: 120 })]);
  return { id: rows[0].id };
}, { roles: ["hr"] });
