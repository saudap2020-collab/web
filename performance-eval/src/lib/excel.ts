import "server-only";
import ExcelJS from "exceljs";
import type { EvalType, Level, ScaleRow } from "./labels";
import { LEVELS, LEVEL_LABEL, TYPE_LABEL } from "./labels";

export type ParsedTemplate = {
  groups: Partial<Record<EvalType, { weight: number | null; questions: { text: string; weight: number; level: Level | null }[] }>>;
  scale: ScaleRow[];
  warnings: string[];
};

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("result" in v) return v.result === undefined || v.result === null ? "" : String(v.result);
    if ("text" in v) return String(v.text);
    if (v instanceof Date) return v.toISOString();
    return "";
  }
  return String(v);
}
function cellNumber(v: ExcelJS.CellValue): number | null {
  const t = cellText(v).replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace("%", "").trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** عمود المستوى (اختياري): فارغ أو «الكل» = لكل المستويات */
export function detectLevel(t: string): Level | null | undefined {
  const v = t.replace(/\s+/g, " ").trim();
  if (!v || /^(الكل|الجميع|كل المستويات|جميع المستويات)$/.test(v)) return null;
  if (/رئيس|تنفيذي|مدير إدارات|ceo/i.test(v)) return "ceo";
  if (/مدير\s*قسم|section/i.test(v)) return "section_manager";
  if (/مدير\s*(ال)?إدارة|director/i.test(v)) return "director";
  if (/موظف|employee/i.test(v)) return "employee";
  return LEVELS.find((l) => l === v) ?? undefined;
}

/** يحدد نوع المجموعة من نص عنوان القسم */
export function detectGroup(title: string): EvalType | null {
  const t = title.replace(/\s+/g, " ");
  if (!/تقييم|معايير|أسئلة/.test(t)) return null;
  if (/الموظف\s*(ل|لـ\s*)مدير|تقييم الموظفين? للمدير|الموظف ← المدير|موظف\s*←\s*مدير|تقييم المدير من|employee.?to.?manager/i.test(t)) return "employee_to_manager";
  if (/الموارد البشرية|\bHR\b/i.test(t)) return "hr_to_employee";
  if (/المدير/.test(t)) return "manager_to_employee";
  return null;
}

/**
 * يقرأ ملف إكسل بنفس شكل "نموذج تقييم الأداء":
 * - عنوان قسم مثل «أولاً: تقييم المدير المباشر (90%)» أو «ثانياً: تقييم قسم الموارد البشرية (10%)»
 *   أو «ثالثاً: تقييم الموظف لمديره المباشر»
 * - تحته صفوف: م | معيار التقييم | الوزن | المستوى (اختياري)
 * - جدول سلّم التقديرات: «96 – 100 | استثنائي | الوصف»
 */
export async function parseTemplate(buf: ArrayBuffer): Promise<ParsedTemplate> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const out: ParsedTemplate = { groups: {}, scale: [], warnings: [] };
  const scaleMins = new Set<number>();

  wb.eachSheet((ws) => {
    let current: EvalType | null = null;
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values: ExcelJS.CellValue[] = [];
      for (let c = 1; c <= Math.max(row.cellCount, 7); c++) values.push(row.getCell(c).value);
      const texts = values.map(cellText).map((s) => s.trim());
      const first = cellNumber(values[0]);
      const joined = texts.filter(Boolean).join(" ");

      // سلّم التقديرات
      const rangeIdx = texts.findIndex((t) => /^\d{1,3}(\.\d+)?\s*[–\-—]\s*\d{1,3}(\.\d+)?$/.test(t));
      if (rangeIdx >= 0 && texts[rangeIdx + 1] && !/^\d/.test(texts[rangeIdx + 1])) {
        const min = Number(texts[rangeIdx].split(/[–\-—]/)[0].trim());
        if (!scaleMins.has(min) && min >= 0 && min <= 100) {
          scaleMins.add(min);
          out.scale.push({ min_score: min, label: texts[rangeIdx + 1].slice(0, 60), description: texts[rangeIdx + 2]?.slice(0, 300) || null });
        }
        return;
      }

      // صف سؤال: رقم | نص | وزن
      if (current && first !== null && texts[1] && !/^\d+(\.\d+)?$/.test(texts[1])) {
        const weight = cellNumber(values[2]);
        if (weight === null || weight <= 0) {
          out.warnings.push(`تم تجاهل «${texts[1].slice(0, 60)}» لأن وزنه غير صالح`);
          return;
        }
        const level = detectLevel(texts[3] ?? "");
        if (level === undefined) out.warnings.push(`المستوى «${texts[3]}» في «${texts[1].slice(0, 40)}» غير معروف — اعتُبر لكل المستويات`);
        out.groups[current]!.questions.push({ text: texts[1].slice(0, 500), weight, level: level ?? null });
        return;
      }

      // عنوان قسم
      const unique = new Set(texts.filter(Boolean));
      if (first === null && unique.size === 1) {
        if (/ملخص|سلم التقديرات|سلّم/.test(joined)) { current = null; return; }
        const g = detectGroup(joined);
        if (g && !/^م$/.test(texts[0])) {
          const pct = joined.match(/(\d+(?:\.\d+)?)\s*[%٪]/);
          current = g;
          out.groups[g] ??= { weight: null, questions: [] };
          if (pct) out.groups[g]!.weight = Number(pct[1]);
        }
      }
    });
  });

  for (const [k, g] of Object.entries(out.groups)) {
    if (g && g.questions.length === 0) {
      out.warnings.push(`القسم «${TYPE_LABEL[k as EvalType]}» بدون أسئلة`);
      delete out.groups[k as EvalType];
    }
  }
  out.scale.sort((a, b) => b.min_score - a.min_score);
  return out;
}

const HEAD_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF3730A3" } };
const SECTION_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE0E7FF" } };
const FONT = "Arial";

/** تصدير الأسئلة والأوزان بنفس شكل ملف الإكسل (يصلح للتعديل ثم الاستيراد) */
export async function buildTemplate(opts: {
  cycleName: string; managerWeight: number; hrWeight: number;
  questions: { type: EvalType; text: string; weight: number; target_level?: Level | null }[]; scale: ScaleRow[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("نموذج التقييم", { views: [{ rightToLeft: true }] });
  ws.columns = [{ width: 6 }, { width: 60 }, { width: 10 }, { width: 26 }];
  ws.addRow([`نموذج تقييم الأداء — ${opts.cycleName}`]).font = { name: FONT, bold: true, size: 14 };
  ws.addRow(["عدّل البنود والأوزان ثم استورد الملف من صفحة «البنود والأوزان». لا تغيّر عناوين الأقسام. عمود المستوى اختياري: اتركه فارغاً ليطبَّق البند على كل المستويات، أو اكتب: رئيس تنفيذي / مدير إدارة / مدير قسم / موظف."]).font = { name: FONT, italic: true, color: { argb: "FF6B7280" } };
  const sections: { type: EvalType; title: string }[] = [
    { type: "manager_to_employee", title: `أولاً: تقييم المدير المباشر (${opts.managerWeight}%)` },
    { type: "hr_to_employee", title: `ثانياً: تقييم قسم الموارد البشرية (${opts.hrWeight}%)` },
    { type: "employee_to_manager", title: "ثالثاً: تقييم الموظف لمديره المباشر (نتيجة مستقلة للمدير)" },
  ];
  for (const s of sections) {
    ws.addRow([]);
    const r = ws.addRow([s.title]);
    ws.mergeCells(r.number, 1, r.number, 4);
    r.font = { name: FONT, bold: true };
    r.getCell(1).fill = SECTION_FILL;
    const h = ws.addRow(["م", "معيار التقييم", "الوزن", "المستوى (اختياري)"]);
    h.eachCell((c) => { c.fill = HEAD_FILL; c.font = { name: FONT, bold: true, color: { argb: "FFFFFFFF" } }; });
    opts.questions.filter((q) => q.type === s.type).forEach((q, i) => {
      ws.addRow([i + 1, q.text, q.weight, q.target_level ? LEVEL_LABEL[q.target_level] : ""]).font = { name: FONT };
    });
  }
  ws.addRow([]);
  ws.addRow(["سلم التقديرات"]).font = { name: FONT, bold: true };
  const sh = ws.addRow(["", "الدرجة", "التقدير", "الوصف"]);
  sh.font = { name: FONT, bold: true };
  ws.getColumn(4).width = 40;
  opts.scale.forEach((s, i) => {
    const max = i === 0 ? 100 : opts.scale[i - 1].min_score - 1;
    ws.addRow(["", `${s.min_score} – ${max}`, s.label, s.description ?? ""]).font = { name: FONT };
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export type SheetSpec = {
  name: string;
  title: string;
  subtitle?: string;
  columns: { header: string; width: number; numFmt?: string }[];
  rows: (string | number | null)[][];
};

export async function buildWorkbook(sheets: SheetSpec[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "نظام تقييم الأداء";
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name, { views: [{ rightToLeft: true, state: "frozen", ySplit: s.subtitle ? 3 : 2 }] });
    ws.columns = s.columns.map((c) => ({ width: c.width }));
    const t = ws.addRow([s.title]);
    t.font = { name: FONT, bold: true, size: 13 };
    ws.mergeCells(t.number, 1, t.number, s.columns.length);
    if (s.subtitle) {
      const st = ws.addRow([s.subtitle]);
      st.font = { name: FONT, color: { argb: "FF6B7280" } };
      ws.mergeCells(st.number, 1, st.number, s.columns.length);
    }
    const h = ws.addRow(s.columns.map((c) => c.header));
    h.eachCell((c) => {
      c.fill = HEAD_FILL;
      c.font = { name: FONT, bold: true, color: { argb: "FFFFFFFF" } };
      c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    });
    for (const r of s.rows) {
      const row = ws.addRow(r);
      row.font = { name: FONT };
      s.columns.forEach((c, i) => { if (c.numFmt) row.getCell(i + 1).numFmt = c.numFmt; });
    }
    ws.autoFilter = { from: { row: h.number, column: 1 }, to: { row: h.number, column: s.columns.length } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
