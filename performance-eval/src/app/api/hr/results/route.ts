import { api, optUuid, uuid } from "@/lib/api";
import { hrResults } from "@/lib/queries";

// النتائج النهائية (JSON) — HR فقط. لغير HR ترجع 403 (من التطبيق ومن قاعدة البيانات)
export const GET = api(async ({ db, req }) => {
  const sp = new URL(req.url).searchParams;
  return { results: await hrResults(db, uuid(sp.get("cycle"), "الدورة"), { department: optUuid(sp.get("department")), manager: optUuid(sp.get("manager")) }) };
}, { roles: ["hr"] });
