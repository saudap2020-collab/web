import { api, body, num, str, uuid } from "@/lib/api";
import { HttpError } from "@/lib/db";
import { getEvaluation } from "@/lib/queries";

type Params = { id: string };

export const GET = api<Params>(async ({ db, params }) => getEvaluation(db, uuid(params.id)));

type Payload = {
  answers?: { questionId: string; score: number | string | null; note?: string | null }[];
  generalNote?: string | null;
  submit?: boolean;
};

// حفظ كمسودة / إرسال نهائي — لصاحب التقييم فقط، والتقييم مسودة، والدورة مفتوحة
export const PUT = api<Params>(async ({ db, me, req, params }) => {
  const ev = await getEvaluation(db, uuid(params.id));
  if (ev.evaluator_id !== me.id) throw new HttpError(403, "لا يمكنك تعديل تقييم شخص آخر");
  if (ev.status === "submitted") throw new HttpError(409, "التقييم مُرسل نهائياً ولا يمكن تعديله");
  if (!ev.cycle_open) throw new HttpError(409, "الدورة مغلقة، لا يمكن تعديل التقييم");

  const b = await body<Payload>(req);
  const allowed = new Set(ev.questions.map((q) => q.id));
  const answers = Array.isArray(b.answers) ? b.answers.slice(0, 200) : [];
  for (const a of answers) {
    const qid = uuid(a.questionId, "السؤال");
    if (!allowed.has(qid)) throw new HttpError(400, "السؤال لا يخص هذا التقييم");
    const score = a.score === null || a.score === "" || a.score === undefined ? null : num(a.score, "الدرجة", 0, 100);
    const note = str(a.note, "الملاحظة", { max: 2000, optional: true });
    await db.query(
      `insert into pe.answers (evaluation_id, question_id, score, note) values ($1, $2, $3, $4)
       on conflict (evaluation_id, question_id) do update set score = excluded.score, note = excluded.note
       where (pe.answers.score, pe.answers.note) is distinct from (excluded.score, excluded.note)`,
      [ev.id, qid, score, note],
    );
  }
  const note = str(b.generalNote, "الملاحظات العامة", { max: 4000, optional: true });
  await db.query(
    `update pe.evaluations set general_note = $2 where id = $1 and general_note is distinct from $2`,
    [ev.id, note],
  );
  if (b.submit === true) {
    await db.query(`update pe.evaluations set status = 'submitted' where id = $1`, [ev.id]);
  }
  return getEvaluation(db, ev.id);
});
