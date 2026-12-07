import { api, body, str } from "@/lib/api";

export const POST = api(async ({ db, req }) => {
  const b = await body<{ old?: string; new?: string }>(req);
  await db.query("select pe.change_my_password($1, $2)", [str(b.old, "كلمة المرور الحالية", { max: 200 }), str(b.new, "كلمة المرور الجديدة", { max: 200 })]);
  return { ok: true };
});
