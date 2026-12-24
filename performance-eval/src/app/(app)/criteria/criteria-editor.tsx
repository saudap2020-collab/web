"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Plus, Save, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { CycleBadge } from "@/components/status-badge";
import { EVAL_TYPES, LEVELS, LEVEL_LABEL, TYPE_HINT, TYPE_LABEL, fmt, type EvalType, type Level, type ScaleRow } from "@/lib/labels";
import { send } from "@/lib/client";
import type { Cycle } from "@/lib/queries";
import { Label } from "@/components/ui/label";
import { selectClass } from "@/components/filters";
import { ScaleEditor } from "./scale-editor";

export type QuestionRow = { id: string; type: EvalType; text: string; weight: number; sort_order: number; is_active: boolean; used: boolean; target_level: Level | null };

type ImportPreview = {
  groups: Partial<Record<EvalType, { weight: number | null; questions: { text: string; weight: number; level: Level | null }[] }>>;
  scale: { min_score: number; label: string }[];
  weights: { mw: number; hw: number } | null;
  warnings: string[];
};

export function CriteriaEditor({ cycle, questions, scale }: { cycle: Cycle; questions: QuestionRow[]; scale: ScaleRow[] }) {
  const router = useRouter();
  const closed = cycle.status === "closed";
  const [v, setV] = useState({ manager_weight: String(cycle.manager_weight), hr_weight: String(cycle.hr_weight) });
  const [preview, setPreview] = useState<{ file: File; data: ImportPreview } | null>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const j = (await send(`/api/criteria/cycles/${cycle.id}/import?dryRun=1`, "POST", fd)) as ImportPreview | null;
    if (j) setPreview({ file, data: j });
  }

  async function applyImport() {
    if (!preview) return;
    const fd = new FormData();
    fd.append("file", preview.file);
    if (await send(`/api/criteria/cycles/${cycle.id}/import`, "POST", fd)) {
      toast.success("تم استيراد البنود والأوزان");
      setPreview(null);
      router.refresh();
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-semibold">{cycle.name}</h2>
        <CycleBadge status={cycle.status} isOpen={cycle.is_open} />
      </div>
      {closed && <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground">الدورة مغلقة: لا يمكن تعديل البنود أو الأوزان.</p>}

      <Card>
        <CardHeader><CardTitle>أوزان المجموعات في النتيجة النهائية</CardTitle></CardHeader>
        <CardContent className="pb-5">
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await send(`/api/criteria/cycles/${cycle.id}/weights`, "PUT", v)) { toast.success("تم حفظ الأوزان"); router.refresh(); }
            }}
          >
            <div className="space-y-1"><Label>وزن تقييم المدير %</Label>
              <Input className="w-28" type="number" min={0} max={100} step="any" dir="ltr" required value={v.manager_weight} disabled={closed}
                onChange={(e) => setV({ manager_weight: e.target.value, hr_weight: e.target.value === "" ? "" : String(100 - Number(e.target.value)) })} />
            </div>
            <div className="space-y-1"><Label>وزن تقييم الموارد البشرية %</Label>
              <Input className="w-28" type="number" min={0} max={100} step="any" dir="ltr" required value={v.hr_weight} disabled={closed}
                onChange={(e) => setV({ hr_weight: e.target.value, manager_weight: e.target.value === "" ? "" : String(100 - Number(e.target.value)) })} />
            </div>
            <Button type="submit" disabled={closed}><Save /> حفظ الأوزان</Button>
          </form>
          <p className="mt-3 text-xs text-muted-foreground">
            النتيجة النهائية = (نتيجة بنود المدير الموزونة × {fmt(Number(v.manager_weight))}%) + (نتيجة بنود HR الموزونة × {fmt(Number(v.hr_weight))}%). نفس الآلية لكل المستويات.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>استيراد من إكسل</CardTitle>
          <p className="text-sm text-muted-foreground">
            ارفع ملف بنفس شكل «نموذج تقييم الأداء»: عنوان القسم مع الوزن (مثل «تقييم المدير المباشر (90%)»)، وتحته صفوف «م | معيار التقييم | الوزن | المستوى (اختياري)»، وجدول سلّم التقديرات.
            الأقسام الموجودة في الملف تستبدل بنود نفس النوع.
          </p>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 pb-5">
          <Button asChild variant="outline" size="sm"><a href={`/api/criteria/cycles/${cycle.id}/template`}><Download /> تنزيل البنود الحالية (قالب)</a></Button>
          <label className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-card px-3 text-sm shadow-xs hover:bg-accent ${closed ? "pointer-events-none opacity-50" : ""}`}>
            <Upload className="size-4" /> رفع ملف إكسل
            <input type="file" accept=".xlsx" className="hidden" disabled={closed} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {preview && (
            <div className="w-full space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-4 text-sm">
              <p className="font-semibold">معاينة «{preview.file.name}»</p>
              {Object.entries(preview.data.groups).map(([t, g]) => (
                <div key={t}>
                  <p className="font-medium">{TYPE_LABEL[t as EvalType]} {g!.weight !== null && <span className="ltr-nums text-muted-foreground">({g!.weight}%)</span>} — {g!.questions.length} سؤال</p>
                  <ol className="list-decimal ps-6 text-muted-foreground">
                    {g!.questions.map((q, i) => <li key={i}>{q.text} <span className="ltr-nums">[{q.weight}]</span>{q.level && <span className="text-primary"> — {LEVEL_LABEL[q.level]} فقط</span>}</li>)}
                  </ol>
                </div>
              ))}
              {preview.data.scale.length > 0 && <p>سلّم التقديرات: {preview.data.scale.map((s) => `${s.label} (${s.min_score}+)`).join("، ")}</p>}
              {preview.data.weights && <p>أوزان المجموعات: المدير {preview.data.weights.mw}% · HR {preview.data.weights.hw}%</p>}
              {preview.data.warnings.map((w, i) => <p key={i} className="text-amber-700 dark:text-amber-300">⚠ {w}</p>)}
              <div className="flex gap-2">
                <Button size="sm" onClick={applyImport}>تأكيد الاستيراد</Button>
                <Button size="sm" variant="outline" onClick={() => setPreview(null)}>إلغاء</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {EVAL_TYPES.map((t) => (
        <QuestionGroup key={t} type={t} cycleId={cycle.id} closed={closed} questions={questions.filter((q) => q.type === t)}
          groupWeight={t === "manager_to_employee" ? cycle.manager_weight : t === "hr_to_employee" ? cycle.hr_weight : null} />
      ))}

      <ScaleEditor scale={scale} />
    </div>
  );
}

function QuestionGroup({ type, cycleId, questions, closed, groupWeight }: { type: EvalType; cycleId: string; questions: QuestionRow[]; closed: boolean; groupWeight: number | null }) {
  const router = useRouter();
  const [rows, setRows] = useState(questions);
  const [newQ, setNewQ] = useState({ text: "", weight: "10", target_level: "" });
  const [saving, setSaving] = useState(false);
  const active = rows.filter((r) => r.is_active);
  // مجموع الأوزان لكل مستوى: البنود العامة + البنود الخاصة بالمستوى
  const totalFor = (l: Level | null) => active.filter((r) => !r.target_level || r.target_level === l).reduce((s, r) => s + Number(r.weight || 0), 0);
  const total = totalFor(null);
  const specific = LEVELS.filter((l) => active.some((r) => r.target_level === l));
  const changed = rows.filter((r) => {
    const o = questions.find((q) => q.id === r.id)!;
    return o.text !== r.text || Number(o.weight) !== Number(r.weight) || o.sort_order !== Number(r.sort_order) || o.is_active !== r.is_active || o.target_level !== r.target_level;
  });

  // مزامنة عند تحديث البيانات من السيرفر
  const key = questions.map((q) => q.id + q.text + q.weight + q.is_active + q.sort_order + q.target_level).join("|");
  const [lastKey, setLastKey] = useState(key);
  if (key !== lastKey) { setLastKey(key); setRows(questions); }

  const upd = (id: string, p: Partial<QuestionRow>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));

  async function saveAll() {
    setSaving(true);
    for (const r of changed) {
      if (!(await send(`/api/criteria/questions/${r.id}`, "PATCH", r))) { setSaving(false); return; }
    }
    setSaving(false);
    toast.success("تم حفظ البنود");
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {TYPE_LABEL[type]}
          {groupWeight !== null && <span className="ltr-nums rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{groupWeight}% من النهائية</span>}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {TYPE_HINT[type]}. مجموع أوزان البنود العامة: <span className="ltr-nums">{fmt(total)}</span> (يُحسب وزن كل بند كنسبة من مجموع البنود التي تنطبق على الشخص).
          {specific.map((l) => <span key={l} className="block">عند تقييم {LEVEL_LABEL[l]}: المجموع <span className="ltr-nums">{fmt(totalFor(l))}</span></span>)}
        </p>
      </CardHeader>
      <CardContent className="space-y-2 pb-5">
        {rows.length === 0 && <p className="text-sm text-muted-foreground">لا توجد بنود.</p>}
        {rows.map((r) => (
          <div key={r.id} className={`grid grid-cols-[3rem_1fr] gap-2 rounded-lg border p-2 sm:grid-cols-[3.5rem_1fr_6rem_9rem_4.5rem_auto] sm:items-center ${r.is_active ? "" : "opacity-55"}`}>
            <Input aria-label="الترتيب" type="number" dir="ltr" value={r.sort_order} disabled={closed} onChange={(e) => upd(r.id, { sort_order: Number(e.target.value) })} />
            <Input aria-label="نص البند" value={r.text} disabled={closed} onChange={(e) => upd(r.id, { text: e.target.value })} />
            <Input aria-label="الوزن" type="number" min={0.01} step="any" dir="ltr" value={r.weight} disabled={closed} onChange={(e) => upd(r.id, { weight: e.target.value as unknown as number })} className="col-start-2 sm:col-start-auto" />
            <select aria-label="المستوى" className={selectClass + " col-start-2 sm:col-start-auto sm:w-full"} value={r.target_level ?? ""} disabled={closed}
              onChange={(e) => upd(r.id, { target_level: (e.target.value || null) as Level | null })}>
              <option value="">كل المستويات</option>
              {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]} فقط</option>)}
            </select>
            <span className="ltr-nums col-start-2 text-xs text-muted-foreground sm:col-start-auto">{!r.is_active ? "معطّل" : (() => { const t = totalFor(r.target_level); return t ? `${fmt((Number(r.weight) / t) * 100, 1)}%` : ""; })()}</span>
            <div className="col-start-2 flex items-center gap-2 sm:col-start-auto">
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={r.is_active} disabled={closed} onChange={(e) => upd(r.id, { is_active: e.target.checked })} /> مفعّل</label>
              <Button size="icon" variant="ghost" aria-label="حذف" disabled={closed} onClick={async () => {
                if (!confirm(r.used ? "على هذا البند إجابات، سيتم تعطيله بدلاً من حذفه. متابعة؟" : "حذف البند؟")) return;
                if (await send(`/api/criteria/questions/${r.id}`, "DELETE")) router.refresh();
              }}><Trash2 /></Button>
            </div>
          </div>
        ))}
        {changed.length > 0 && <Button size="sm" onClick={saveAll} disabled={saving}><Save /> حفظ التعديلات ({changed.length})</Button>}
        {!closed && (
          <form
            className="grid grid-cols-[1fr_6rem] gap-2 border-t pt-3 sm:grid-cols-[1fr_6rem_9rem_auto]"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await send(`/api/criteria/cycles/${cycleId}/questions`, "POST", { type, ...newQ })) {
                setNewQ({ text: "", weight: "10", target_level: "" });
                router.refresh();
              }
            }}
          >
            <Input placeholder="بند جديد" required value={newQ.text} onChange={(e) => setNewQ({ ...newQ, text: e.target.value })} />
            <Input aria-label="الوزن" type="number" min={0.01} step="any" dir="ltr" required value={newQ.weight} onChange={(e) => setNewQ({ ...newQ, weight: e.target.value })} />
            <select aria-label="المستوى" className={selectClass + " sm:w-full"} value={newQ.target_level} onChange={(e) => setNewQ({ ...newQ, target_level: e.target.value })}>
              <option value="">كل المستويات</option>
              {LEVELS.map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]} فقط</option>)}
            </select>
            <Button type="submit" size="sm" variant="outline" className="sm:h-9"><Plus /> إضافة</Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
