"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MessageSquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { fmt, ratingFor, weightedScore, type ScaleRow } from "@/lib/labels";
import type { EvaluationDetail } from "@/lib/queries";

type Row = { score: string; note: string; showNote: boolean };

export function EvaluationForm({ evaluation, scale, editable }: { evaluation: EvaluationDetail; scale: ScaleRow[]; editable: boolean }) {
  const router = useRouter();
  const initial = useMemo(
    () => Object.fromEntries(evaluation.questions.map((q) => [q.id, { score: q.score === null ? "" : String(q.score), note: q.note ?? "", showNote: Boolean(q.note) }])) as Record<string, Row>,
    [evaluation],
  );
  const [rows, setRows] = useState(initial);
  const [generalNote, setGeneralNote] = useState(evaluation.general_note ?? "");
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<null | "save" | "submit">(null);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const totalWeight = evaluation.questions.reduce((s, q) => s + q.weight, 0);
  const parsed = (v: string) => (v.trim() === "" ? null : Number(v));
  const invalid = (v: string) => { const n = parsed(v); return n !== null && (!Number.isFinite(n) || n < 0 || n > 100); };
  const items = evaluation.questions.map((q) => ({ score: invalid(rows[q.id].score) ? null : parsed(rows[q.id].score), weight: q.weight }));
  const score = weightedScore(items);
  const answered = items.filter((i) => i.score !== null).length;
  const complete = answered === evaluation.questions.length;

  function update(id: string, patch: Partial<Row>) {
    setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }));
    setDirty(true);
  }

  async function save(submit: boolean) {
    if (evaluation.questions.some((q) => invalid(rows[q.id].score))) {
      toast.error("الدرجة لازم تكون رقم من 0 إلى 100");
      return;
    }
    if (submit) {
      if (!complete) {
        toast.error(`باقي ${evaluation.questions.length - answered} سؤال بدون درجة`);
        return;
      }
      if (!confirm("بعد الإرسال النهائي لا يمكن تعديل التقييم. متأكد؟")) return;
    }
    setPending(submit ? "submit" : "save");
    const res = await fetch(`/api/evaluations/${evaluation.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        answers: evaluation.questions.map((q) => ({ questionId: q.id, score: parsed(rows[q.id].score), note: rows[q.id].note || null })),
        generalNote: generalNote || null,
        submit,
      }),
    });
    const j = await res.json().catch(() => ({}));
    setPending(null);
    if (!res.ok) {
      toast.error(j.error ?? "تعذر الحفظ");
      return;
    }
    setDirty(false);
    toast.success(submit ? "تم إرسال التقييم نهائياً" : "تم الحفظ كمسودة");
    router.refresh();
  }

  return (
    <>
      <details className="rounded-lg border bg-card p-3 text-sm">
        <summary className="cursor-pointer font-medium">سلّم التقديرات</summary>
        <ul className="mt-2 space-y-1">
          {scale.map((s, i) => (
            <li key={s.label} className="flex gap-2">
              <span className="ltr-nums w-20 shrink-0 text-muted-foreground">{s.min_score}{i === 0 ? "–100" : `–${scale[i - 1].min_score - 1}`}</span>
              <span className="font-medium">{s.label}</span>
              <span className="text-muted-foreground">{s.description}</span>
            </li>
          ))}
        </ul>
      </details>

      <ol className="space-y-3">
        {evaluation.questions.map((q, i) => {
          const r = rows[q.id];
          const val = parsed(r.score);
          const bad = invalid(r.score);
          return (
            <li key={q.id}>
              <Card>
                <CardContent className="space-y-3 py-4">
                  <div className="flex items-start gap-3">
                    <span className="ltr-nums flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">{i + 1}</span>
                    <div className="flex-1">
                      <p className="font-medium">{q.text}</p>
                      <p className="text-xs text-muted-foreground">
                        الوزن داخل المجموعة: <span className="ltr-nums">{fmt((q.weight / totalWeight) * 100, 1)}%</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-sm">
                      <span className="text-muted-foreground">الدرجة (من 100)</span>
                      {editable ? (
                        <input
                          type="number" inputMode="decimal" min={0} max={100} step="any" dir="ltr"
                          aria-label={`درجة السؤال ${i + 1}`}
                          className={cn("h-10 w-24 rounded-md border bg-card px-2 text-center text-base font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                            bad ? "border-destructive" : "border-input")}
                          value={r.score}
                          onChange={(e) => update(q.id, { score: e.target.value })}
                        />
                      ) : (
                        <span className="ltr-nums text-lg font-semibold">{fmt(val)}</span>
                      )}
                    </label>
                    {editable && (
                      <input type="range" min={0} max={100} step={1} aria-hidden tabIndex={-1}
                        className="w-full flex-1 accent-[var(--primary)] sm:w-auto"
                        value={val ?? 0} onChange={(e) => update(q.id, { score: e.target.value })} />
                    )}
                    <span className={cn("rounded-full px-2 py-0.5 text-xs", val === null || bad ? "text-muted-foreground" : "bg-primary/10 text-primary")}>
                      {bad ? "0 – 100 فقط" : ratingFor(val, scale) ?? "بدون درجة"}
                    </span>
                  </div>
                  {editable ? (
                    r.showNote ? (
                      <Textarea placeholder="ملاحظة (اختياري)" maxLength={2000} value={r.note} onChange={(e) => update(q.id, { note: e.target.value })} />
                    ) : (
                      <button type="button" className="flex items-center gap-1 text-xs text-primary hover:underline" onClick={() => update(q.id, { showNote: true })}>
                        <MessageSquarePlus className="size-3.5" /> إضافة ملاحظة
                      </button>
                    )
                  ) : (
                    r.note && <p className="rounded-md bg-muted p-2 text-sm whitespace-pre-wrap">{r.note}</p>
                  )}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ol>

      <Card>
        <CardContent className="space-y-2 py-4">
          <p className="font-medium">ملاحظات عامة {editable && <span className="text-xs text-muted-foreground">(اختياري)</span>}</p>
          {editable ? (
            <Textarea maxLength={4000} value={generalNote} onChange={(e) => { setGeneralNote(e.target.value); setDirty(true); }} />
          ) : (
            <p className="text-sm whitespace-pre-wrap text-muted-foreground">{generalNote || "—"}</p>
          )}
        </CardContent>
      </Card>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="text-sm">
            <span className="text-muted-foreground">النتيجة الموزونة: </span>
            <span className="ltr-nums text-lg font-bold">{fmt(score)}</span>
            <span className="text-muted-foreground"> / 100</span>
            {score !== null && <span className="ms-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{ratingFor(score, scale)}</span>}
            <span className="ms-3 text-xs text-muted-foreground">أُجيب <span className="ltr-nums">{answered}/{evaluation.questions.length}</span></span>
          </div>
          {editable && (
            <div className="flex gap-2">
              <Button variant="outline" disabled={pending !== null} onClick={() => save(false)}>
                {pending === "save" ? "جارٍ الحفظ…" : "حفظ كمسودة"}
              </Button>
              <Button variant="success" disabled={pending !== null} onClick={() => save(true)}>
                {pending === "submit" ? "جارٍ الإرسال…" : "إرسال نهائي"}
              </Button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
