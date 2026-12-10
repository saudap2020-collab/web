import { num, str } from "./api";
import { HttpError } from "./db";

const KINDS = ["annual", "semiannual", "quarterly", "other"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function cycleFields(b: Record<string, unknown>) {
  if (!KINDS.includes(String(b.kind))) throw new HttpError(400, "نوع الدورة غير صالح");
  if (!DATE.test(String(b.start_date)) || !DATE.test(String(b.end_date))) throw new HttpError(400, "التاريخ غير صالح");
  if (String(b.end_date) < String(b.start_date)) throw new HttpError(400, "تاريخ النهاية قبل البداية");
  const mw = num(b.manager_weight, "وزن المدير", 0, 100);
  const hw = num(b.hr_weight, "وزن الموارد البشرية", 0, 100);
  if (Math.abs(mw + hw - 100) > 0.001) throw new HttpError(400, "مجموع وزن المدير ووزن الموارد البشرية لازم يساوي 100%");
  return { name: str(b.name, "اسم الدورة", { max: 120 }), kind: String(b.kind), start: String(b.start_date), end: String(b.end_date), mw, hw };
}

