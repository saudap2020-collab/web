import { api, body, str, uuid } from "@/lib/api";

export const POST = api<{ id: string }>(async ({ db, req, params }) => {
  const b = await body<{ password?: string }>(req);
  await db.query("select pe.hr_set_password($1, $2)", [uuid(params.id), str(b.password, "كلمة المرور", { max: 200 })]);
  return { ok: true };
}, { roles: ["hr"] });
