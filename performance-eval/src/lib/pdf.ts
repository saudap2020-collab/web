import "server-only";
import path from "node:path";
import { readFileSync } from "node:fs";
import PDFDocument from "pdfkit";

/**
 * توليد PDF عربي (RTL) على السيرفر.
 * pdfkit/fontkit يشكّل الحروف العربية داخل الكلمة، لكن لا يرتّب الكلمات من اليمين لليسار؛
 * لذلك نرصّ الكلمات بأنفسنا من اليمين، ونستخدم خط لاتيني للأرقام والرموز.
 */
const FONT_DIR = path.join(process.cwd(), "node_modules/@fontsource/ibm-plex-sans-arabic/files");
const fontFile = (subset: "arabic" | "latin", weight: 400 | 700) =>
  readFileSync(path.join(FONT_DIR, `ibm-plex-sans-arabic-${subset}-${weight}-normal.woff`));

const AR = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;

type Doc = InstanceType<typeof PDFDocument>;
type Run = { text: string; ar: boolean };
type TextOpts = { size?: number; bold?: boolean; color?: string; align?: "right" | "center" | "left" };

function splitRuns(word: string): Run[] {
  const runs: Run[] = [];
  for (const ch of word) {
    const ar = AR.test(ch) || ch === "‌";
    const last = runs[runs.length - 1];
    if (last && last.ar === ar) last.text += ch;
    else runs.push({ text: ch, ar });
  }
  return runs;
}

export class RtlPdf {
  doc: Doc;
  readonly margin = 36;

  constructor(opts: { landscape?: boolean; title: string }) {
    this.doc = new PDFDocument({
      size: "A4", layout: opts.landscape ? "landscape" : "portrait", margin: this.margin,
      info: { Title: opts.title, Producer: "نظام تقييم الأداء" }, bufferPages: true,
    });
    this.doc.registerFont("ar", fontFile("arabic", 400));
    this.doc.registerFont("arb", fontFile("arabic", 700));
    this.doc.registerFont("la", fontFile("latin", 400));
    this.doc.registerFont("lab", fontFile("latin", 700));
  }

  get width() { return this.doc.page.width - this.margin * 2; }
  get right() { return this.doc.page.width - this.margin; }
  get bottom() { return this.doc.page.height - this.margin - 14; }

  private font(ar: boolean, bold?: boolean) { return ar ? (bold ? "arb" : "ar") : (bold ? "lab" : "la"); }

  private wordWidth(word: string, size: number, bold?: boolean) {
    return splitRuns(word).reduce((w, r) => w + this.doc.font(this.font(r.ar, bold)).fontSize(size).widthOfString(r.text), 0);
  }

  /** يقسم النص لأسطر حسب العرض */
  lines(text: string, width: number, size = 10, bold?: boolean): string[][] {
    const out: string[][] = [];
    for (const para of String(text ?? "").split(/\n/)) {
      const words = para.split(/\s+/).filter(Boolean);
      const space = this.doc.font("la").fontSize(size).widthOfString(" ");
      let line: string[] = [];
      let w = 0;
      for (const word of words) {
        const ww = this.wordWidth(word, size, bold);
        if (line.length && w + space + ww > width) { out.push(line); line = []; w = 0; }
        w += (line.length ? space : 0) + ww;
        line.push(word);
      }
      out.push(line);
    }
    return out;
  }

  lineHeight(size = 10) { return size * 1.55; }

  /** يكتب نصاً داخل صندوق يبدأ من x (يسار) بعرض width */
  text(text: string, x: number, y: number, width: number, o: TextOpts = {}): number {
    const size = o.size ?? 10;
    const lh = this.lineHeight(size);
    const space = this.doc.font("la").fontSize(size).widthOfString(" ");
    const lines = this.lines(text, width, size, o.bold);
    lines.forEach((words, i) => {
      const total = words.reduce((s, w) => s + this.wordWidth(w, size, o.bold), 0) + space * Math.max(0, words.length - 1);
      const rtl = words.some((w) => AR.test(w)) || o.align !== "left";
      let cursor = o.align === "center" ? x + (width + total) / 2 : o.align === "left" ? x + total : x + width;
      // في سطر عربي: الكلمات اللاتينية المتتالية (مثل الأسماء الإنجليزية) تحافظ على ترتيبها من اليسار لليمين
      let ordered: string[] = [];
      if (rtl) {
        let latin: string[] = [];
        for (const w of words) {
          if (/[A-Za-z]/.test(w)) latin.push(w);
          else { ordered.push(...latin.reverse(), w); latin = []; }
        }
        ordered.push(...latin.reverse());
      } else ordered = [...words].reverse();
      for (const word of ordered) {
        // داخل الكلمة: المقاطع تُرصّ من اليمين لليسار
        const arabicWord = AR.test(word);
        for (const r0 of splitRuns(word)) {
          // الأقواس داخل كلمة عربية تنعكس (مثل «(مسودة)»)
          const r = arabicWord && !r0.ar ? { ...r0, text: r0.text.replace(/[()[\]]/g, (c) => ({ "(": ")", ")": "(", "[": "]", "]": "[" })[c]!) } : r0;
          const f = this.font(r.ar, o.bold);
          const rw = this.doc.font(f).fontSize(size).widthOfString(r.text);
          cursor -= rw;
          this.doc.fillColor(o.color ?? "#111827").text(r.text, cursor, y + i * lh, { lineBreak: false });
        }
        cursor -= space;
      }
    });
    return lines.length * lh;
  }

  heading(title: string, subtitle?: string) {
    let y = this.doc.y;
    y += this.text(title, this.margin, y, this.width, { size: 16, bold: true });
    if (subtitle) y += this.text(subtitle, this.margin, y, this.width, { size: 9.5, color: "#6b7280" });
    this.doc.y = y + 8;
  }

  /** جدول من اليمين لليسار؛ أول عمود في الأعلى = أقصى اليمين */
  table(columns: { header: string; width: number; align?: "right" | "center" }[], rows: (string | number | null)[][]) {
    const total = columns.reduce((s, c) => s + c.width, 0);
    const widths = columns.map((c) => (c.width / total) * this.width);
    const pad = 4;
    const size = 8.5;
    const drawRow = (cells: string[], bold: boolean, fill?: string, color?: string) => {
      const heights = cells.map((c, i) => this.lines(c, widths[i] - pad * 2, size, bold).length * this.lineHeight(size));
      const h = Math.max(...heights) + pad * 2;
      if (this.doc.y + h > this.bottom) {
        this.doc.addPage();
        this.doc.y = this.margin;
        if (!bold) drawRow(columns.map((c) => c.header), true, "#3730a3", "#ffffff");
      }
      const y = this.doc.y;
      if (fill) this.doc.rect(this.margin, y, this.width, h).fill(fill);
      let xr = this.right;
      cells.forEach((c, i) => {
        const x = xr - widths[i];
        this.text(c, x + pad, y + pad, widths[i] - pad * 2, { size, bold, color, align: columns[i].align ?? "right" });
        xr = x;
      });
      this.doc.moveTo(this.margin, y + h).lineTo(this.right, y + h).lineWidth(0.5).strokeColor("#e5e7eb").stroke();
      this.doc.y = y + h;
    };
    drawRow(columns.map((c) => c.header), true, "#3730a3", "#ffffff");
    rows.forEach((r, i) => drawRow(r.map((v) => (v === null || v === undefined ? "—" : String(v))), false, i % 2 ? "#f9fafb" : undefined));
    this.doc.y += 10;
  }

  async toBuffer(footer: string): Promise<Buffer> {
    const range = this.doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      this.doc.switchToPage(i);
      this.doc.page.margins.bottom = 0;
      const y = this.doc.page.height - this.margin + 4;
      this.text(`${footer} — صفحة ${i + 1} من ${range.count}`, this.margin, y, this.width, { size: 7.5, color: "#9ca3af", align: "center" });
    }
    const chunks: Buffer[] = [];
    return new Promise((resolve, reject) => {
      this.doc.on("data", (c: Buffer) => chunks.push(c));
      this.doc.on("end", () => resolve(Buffer.concat(chunks)));
      this.doc.on("error", reject);
      this.doc.end();
    });
  }
}
