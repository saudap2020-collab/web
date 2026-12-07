import { api, optUuid, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";
import { exportExcel, exportPdf } from "@/lib/report";

// تصدير التقارير — HR فقط (403 لأي دور آخر)
export const GET = api(async ({ db, req }) => {
  const sp = new URL(req.url).searchParams;
  const f = { cycle: uuid(sp.get("cycle"), "الدورة"), department: optUuid(sp.get("department")), manager: optUuid(sp.get("manager")) };
  const format = sp.get("format");
  if (format !== "xlsx" && format !== "pdf") throw new HttpError(400, "الصيغة غير مدعومة");
  await db.query("select pe.log_export($1)", [JSON.stringify({ format, ...f })]);
  const { buf, name } = format === "xlsx" ? await exportExcel(db, f) : await exportPdf(db, f);
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": format === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf",
      "content-disposition": `attachment; filename="report.${format}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "no-store",
    },
  });
}, { roles: ["hr"] });
