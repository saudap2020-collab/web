// اختبارات الصلاحيات على مستوى قاعدة البيانات (RLS + Triggers) — بدون الواجهة أو الـ API.
// الاستخدام: ADMIN_DATABASE_URL=... DATABASE_URL=... npm test
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ADMIN = process.env.ADMIN_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/postgres";
const APP = process.env.DATABASE_URL ?? "postgres://pe_app:app_dev_pw@127.0.0.1:54329/postgres";
if (!/127\.0\.0\.1|localhost/.test(ADMIN)) throw new Error("اختبارات قاعدة البيانات تعمل على قاعدة محلية فقط");

const CYCLE = "e0000000-0000-0000-0000-000000000001";
const CLOSED = "e0000000-0000-0000-0000-000000000002";
const U = {
  ceo: "b0000000-0000-0000-0000-000000000000",
  hr: "a0000000-0000-0000-0000-000000000001", hr2: "a0000000-0000-0000-0000-000000000002",
  m1: "b0000000-0000-0000-0000-000000000001", m2: "b0000000-0000-0000-0000-000000000002",
  s1: "b0000000-0000-0000-0000-000000000003",
  e1: "c0000000-0000-0000-0000-000000000001", e2: "c0000000-0000-0000-0000-000000000002",
  e3: "c0000000-0000-0000-0000-000000000003", e4: "c0000000-0000-0000-0000-000000000004",
  e5: "c0000000-0000-0000-0000-000000000005",
};
const EMAIL = {
  ceo: "ceo@demo.local", hr: "hr@demo.local", hr2: "hr2@demo.local", m1: "manager1@demo.local", m2: "manager2@demo.local",
  s1: "section1@demo.local", e1: "emp1@demo.local", e2: "emp2@demo.local", e3: "emp3@demo.local", e4: "emp4@demo.local", e5: "emp5@demo.local",
};
const ins = (type) => `insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id) values ($1, '${type}', $2, $3) returning id`;

let admin, app;
const tokens = {};

async function as(who, sql, params = []) {
  const c = await app.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('pe.session', $1, true)", [tokens[who] ?? ""]);
    const r = await c.query(sql, params);
    await c.query("commit");
    return r.rows;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}

beforeAll(async () => {
  admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  const root = path.resolve(import.meta.dirname, "..");
  await admin.query("drop schema if exists pe cascade");
  for (const f of readdirSync(path.join(root, "db/migrations")).sort()) await admin.query(readFileSync(path.join(root, "db/migrations", f), "utf8"));
  await admin.query("alter role pe_app with login password 'app_dev_pw'");
  await admin.query(readFileSync(path.join(root, "db/seed.sql"), "utf8"));
  app = new pg.Pool({ connectionString: APP, max: 3 });
  for (const [k, email] of Object.entries(EMAIL)) {
    const { rows } = await app.query("select pe.login($1, 'Demo@1234') r", [email]);
    tokens[k] = rows[0].r.token;
  }
});
afterAll(async () => {
  await app?.end();
  await admin?.end();
});

describe("الهوية والجلسات", () => {
  it("بدون جلسة: لا يرى أي بيانات", async () => {
    expect(await as("none", "select id from pe.users")).toHaveLength(0);
    expect(await as("none", "select * from pe.evaluations")).toHaveLength(0);
    expect(await as("none", "select * from pe.cycles")).toHaveLength(0);
  });
  it("كلمة مرور خاطئة ترفض، وبعد 5 محاولات يُقفل الحساب", async () => {
    for (let i = 0; i < 5; i++) {
      const { rows } = await app.query("select pe.login('emp5@demo.local', 'wrong') r");
      expect(rows[0].r.ok).toBe(false);
    }
    const { rows } = await app.query("select pe.login('emp5@demo.local', 'Demo@1234') r");
    expect(rows[0].r.reason).toBe("locked");
    await admin.query("update pe.users set failed_logins = 0, locked_until = null where email = 'emp5@demo.local'");
  });
  it("كلمات المرور مشفّرة (bcrypt) ولا يمكن لدور التطبيق قراءتها", async () => {
    const { rows } = await admin.query("select password_hash from pe.users limit 1");
    expect(rows[0].password_hash).toMatch(/^\$2[aby]\$/);
    await expect(as("hr", "select password_hash from pe.users")).rejects.toThrow(/permission denied/);
  });
  it("لا وصول مباشر لجدول الجلسات", async () => {
    await expect(as("hr", "select * from pe.sessions")).rejects.toThrow(/permission denied/);
  });
  it("الجلسة تنتهي بعد مدة الخمول", async () => {
    const { rows } = await app.query("select pe.login('emp3@demo.local', 'Demo@1234') r");
    const t = rows[0].r.token;
    await admin.query("update pe.sessions set last_seen_at = now() - interval '31 minutes' where token_hash = pe.hash_token($1)", [t]);
    tokens.tmp = t;
    expect(await as("tmp", "select * from pe.touch_session()")).toHaveLength(0);
  });
  it("رمز جلسة مزوّر لا يعطي هوية", async () => {
    tokens.fake = "0".repeat(64);
    expect(await as("fake", "select pe.uid() id")).toEqual([{ id: null }]);
  });
});

describe("الموظف", () => {
  it("يرى نفسه ومديره المباشر فقط", async () => {
    const rows = await as("e1", "select id from pe.users");
    expect(rows.map((r) => r.id).sort()).toEqual([U.s1, U.e1].sort());
  });
  it("يرى تقييمه هو لمديره فقط، ولا يرى أي تقييم مكتوب عنه", async () => {
    const rows = await as("e1", "select evaluator_id, evaluatee_id, type from pe.evaluations");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ evaluator_id: U.e1, evaluatee_id: U.s1, type: "employee_to_manager" });
    expect(await as("e1", "select * from pe.evaluations where evaluatee_id = $1", [U.e1])).toHaveLength(0);
  });
  it("لا يرى إجابات تقييمات غيره", async () => {
    expect(await as("e1", "select distinct evaluation_id from pe.answers")).toHaveLength(1);
  });
  it("لا يرى بنود الموارد البشرية", async () => {
    const rows = await as("e1", "select distinct type from pe.questions");
    expect(rows.map((r) => r.type).sort()).toEqual(["employee_to_manager", "manager_to_employee"]);
  });
  it("لا يستطيع تقييم مدير غير مديره، ولا زميله، ولا انتحال مقيّم آخر، ولا تقييم HR", async () => {
    await expect(as("e1", ins("employee_to_manager"), [CYCLE, U.e1, U.m1])).rejects.toThrow();
    await expect(as("e1", ins("manager_to_employee"), [CYCLE, U.e1, U.e2])).rejects.toThrow();
    await expect(as("e2", ins("employee_to_manager"), [CYCLE, U.e1, U.s1])).rejects.toThrow();
    await expect(as("e1", ins("hr_to_employee"), [CYCLE, U.e1, U.e2])).rejects.toThrow();
  });
  it("لا يصل لنتائج HR ولا سجل العمليات", async () => {
    await expect(as("e1", "select * from pe.hr_cycle_results($1)", [CYCLE])).rejects.toMatchObject({ code: "42501" });
    expect(await as("e1", "select * from pe.audit_log")).toHaveLength(0);
  });
  it("لا يعدّل المستخدمين أو البنود", async () => {
    expect(await as("e1", "update pe.users set full_name = 'x' where id = $1 returning id", [U.e1])).toHaveLength(0);
    expect(await as("e1", "update pe.questions set weight = 99 returning id")).toHaveLength(0);
    await expect(as("e1", "insert into pe.departments (name) values ('x')")).rejects.toThrow();
  });
  it("مسودة ثم إرسال نهائي، وبعدها لا تعديل", async () => {
    const [ev] = await as("e2", ins("employee_to_manager"), [CYCLE, U.e2, U.s1]);
    const qs = await as("e2", "select id from pe.questions where cycle_id = $1 and type = 'employee_to_manager'", [CYCLE]);
    await as("e2", "insert into pe.answers (evaluation_id, question_id, score) values ($1, $2, 90)", [ev.id, qs[0].id]);
    await expect(as("e2", "update pe.evaluations set status = 'submitted' where id = $1", [ev.id])).rejects.toThrow(/بدون درجة/);
    for (const q of qs.slice(1)) await as("e2", "insert into pe.answers (evaluation_id, question_id, score, note) values ($1, $2, 75, 'ملاحظة')", [ev.id, q.id]);
    await as("e2", "update pe.evaluations set status = 'submitted' where id = $1", [ev.id]);
    expect(await as("e2", "update pe.answers set score = 10 where evaluation_id = $1 returning 1", [ev.id])).toHaveLength(0);
    expect(await as("e2", "update pe.evaluations set general_note = 'x' where id = $1 returning 1", [ev.id])).toHaveLength(0);
    // مدير القسم المُقيَّم لا يرى التقييم
    expect(await as("s1", "select * from pe.evaluations where id = $1", [ev.id])).toHaveLength(0);
    expect(await as("s1", "select * from pe.answers where evaluation_id = $1", [ev.id])).toHaveLength(0);
  });
});

describe("المستويات: رئيس تنفيذي ← مدير إدارة ← مدير قسم ← موظف", () => {
  it("كل شخص يرى نفسه ومديره المباشر ومرؤوسيه المباشرين فقط", async () => {
    const ids = async (who) => (await as(who, "select id from pe.users")).map((r) => r.id).sort();
    expect(await ids("s1")).toEqual([U.s1, U.m1, U.e1, U.e2].sort());
    expect(await ids("m1")).toEqual([U.m1, U.ceo, U.s1, U.e3].sort());
    expect(await ids("ceo")).toEqual([U.ceo, U.m1, U.m2, U.hr, U.hr2].sort());
  });
  it("مدير القسم يقيّم موظفيه ويقيّم مديره، ولا يقيّم من هم تحت غيره", async () => {
    expect((await as("s1", "select pe.can_evaluate('manager_to_employee', $1, $2) ok", [U.s1, U.e2]))[0].ok).toBe(true);
    await expect(as("s1", ins("manager_to_employee"), [CYCLE, U.s1, U.e3])).rejects.toThrow();
    const rows = await as("s1", "select type, evaluatee_id from pe.evaluations where type = 'employee_to_manager'");
    expect(rows).toEqual([{ type: "employee_to_manager", evaluatee_id: U.m1 }]);
  });
  it("مدير الإدارة لا يرى تقييمات مدير القسم لموظفيه (يرى تقييماته فقط)", async () => {
    const rows = await as("m1", "select evaluator_id from pe.evaluations");
    expect(rows.every((r) => r.evaluator_id === U.m1)).toBe(true);
    expect(await as("m1", "select id from pe.users where id = any($1)", [[U.e1, U.e2]])).toHaveLength(0);
  });
  it("الرئيس التنفيذي يقيّم مدراء الإدارات، ولا أحد فوقه", async () => {
    expect(await as("ceo", ins("manager_to_employee"), [CYCLE, U.ceo, U.m1])).toHaveLength(1);
    await expect(as("ceo", ins("employee_to_manager"), [CYCLE, U.ceo, U.m1])).rejects.toThrow();
  });
  it("المدير المباشر لازم يكون بمستوى أعلى", async () => {
    await expect(as("hr", "update pe.users set manager_id = $2 where id = $1", [U.e3, U.e1])).rejects.toThrow(/مستوى أعلى/);
    await expect(as("hr", "update pe.users set manager_id = $2 where id = $1", [U.m1, U.s1])).rejects.toThrow(/مستوى أعلى/);
    await expect(as("hr", "update pe.users set level = 'employee' where id = $1", [U.s1])).rejects.toThrow(/موظفون تحت/);
  });
  it("نقل موظف لمدير آخر ينقل الصلاحيات معه", async () => {
    await as("hr", "update pe.users set manager_id = $2 where id = $1", [U.e3, U.m2]);
    expect(await as("m2", "select id from pe.users where id = $1", [U.e3])).toHaveLength(1);
    expect(await as("m1", "select id from pe.users where id = $1", [U.e3])).toHaveLength(0);
    await as("hr", "update pe.users set manager_id = $2 where id = $1", [U.e3, U.m1]);
  });
  it("البنود الخاصة بمستوى تظهر فقط عند تقييم ذلك المستوى", async () => {
    const [own] = await as("hr", "select id from pe.evaluations where type = 'manager_to_employee' and evaluatee_id = $1", [U.s1]);
    const [emp] = await as("hr", "select id from pe.evaluations where type = 'manager_to_employee' and evaluatee_id = $1", [U.e1]);
    const total = async (id) => Number((await as("hr", "select total from pe.evaluation_scores where evaluation_id = $1", [id]))[0].total);
    expect(await total(own.id)).toBe(10);
    expect(await total(emp.id)).toBe(9);
    const [special] = await as("s1", "select id from pe.questions where target_level = 'section_manager'");
    const [draft] = await as("s1", "select id from pe.evaluations where evaluatee_id = $1 and type = 'manager_to_employee'", [U.e2]);
    await expect(as("s1", "insert into pe.answers (evaluation_id, question_id, score) values ($1, $2, 50)", [draft.id, special.id])).rejects.toThrow(/لا يخص/);
  });
});

describe("الموارد البشرية", () => {
  it("ترى جميع المستخدمين والتقييمات بكل أنواعها", async () => {
    expect((await as("hr", "select id from pe.users")).length).toBe(11);
    const types = await as("hr", "select distinct type from pe.evaluations order by type");
    expect(types.map((t) => t.type).sort()).toEqual(["employee_to_manager", "hr_to_employee", "manager_to_employee"]);
  });
  it("تقيّم الجميع بكل المستويات (بما فيهم الرئيس التنفيذي) لكن ليس نفسها", async () => {
    expect(await as("hr2", ins("hr_to_employee"), [CYCLE, U.hr2, U.ceo])).toHaveLength(1);
    expect(await as("hr2", ins("hr_to_employee"), [CYCLE, U.hr2, U.m2])).toHaveLength(1);
    await expect(as("hr2", ins("hr_to_employee"), [CYCLE, U.hr2, U.hr2])).rejects.toThrow();
  });
  it("تحسب النتيجة النهائية بنفس الآلية لكل المستويات", async () => {
    const r = async (id) => (await as("hr", "select * from pe.hr_cycle_results($1) where employee_id = $2", [CYCLE, id]))[0];
    // موظف: 8000/90 = 88.89 ، HR = 100 → 88.89×0.9 + 100×0.1 = 90
    const e1 = await r(U.e1);
    expect(Number(e1.manager_score)).toBeCloseTo(88.89, 2);
    expect(Number(e1.final_score)).toBeCloseTo(90, 2);
    expect(e1.rating).toBe("متميز");
    // مدير قسم (فيه بند خاص بمستواه): (90×90 + 85×10)/100 = 89.5 ، HR = 92 → 89.75
    const s1 = await r(U.s1);
    expect(Number(s1.manager_score)).toBeCloseTo(89.5, 2);
    expect(Number(s1.hr_score)).toBeCloseTo(92, 2);
    expect(Number(s1.final_score)).toBeCloseTo(89.75, 2);
    expect(s1.level).toBe("section_manager");
  });
  it("تقييم الموظف لمديره نتيجة مستقلة للمدير", async () => {
    const rows = await as("hr", "select * from pe.hr_cycle_results($1) where employee_id = any($2)", [CYCLE, [U.m2, U.s1, U.m1]]);
    const by = Object.fromEntries(rows.map((r) => [r.employee_id, r]));
    expect(Number(by[U.m2].as_manager_score)).toBe(92);
    expect(Number(by[U.s1].as_manager_score)).toBeCloseTo(81.5, 2); // متوسط تقييم محمد (85) وريم (78)
    expect(Number(by[U.m1].as_manager_score)).toBe(80);
    expect(by[U.m2].final_score).toBeNull();
  });
  it("موظف HR لا يرى أي تقييم مكتوب عنه، ولا نتيجته، ولا سجله", async () => {
    const [ev] = await as("ceo", ins("manager_to_employee"), [CYCLE, U.ceo, U.hr]);
    const [q] = await as("ceo", "select id from pe.questions where cycle_id = $1 and type = 'manager_to_employee' limit 1", [CYCLE]);
    await as("ceo", "insert into pe.answers (evaluation_id, question_id, score) values ($1, $2, 40)", [ev.id, q.id]);
    expect(await as("hr", "select id from pe.evaluations where evaluatee_id = $1", [U.hr])).toHaveLength(0);
    expect(await as("hr", "select 1 from pe.answers where evaluation_id = $1", [ev.id])).toHaveLength(0);
    expect(await as("hr", "select 1 from pe.hr_cycle_results($1) where employee_id = $2", [CYCLE, U.hr])).toHaveLength(0);
    expect(await as("hr", "select 1 from pe.audit_log where entity_id = $1", [ev.id])).toHaveLength(0);
    await expect(as("hr", "select pe.hr_reopen_evaluation($1)", [ev.id])).rejects.toMatchObject({ code: "42501" });
    // زميلتها في HR تراه
    expect(await as("hr2", "select id from pe.evaluations where id = $1", [ev.id])).toHaveLength(1);
    expect((await as("hr2", "select 1 from pe.audit_log where entity_id = $1", [ev.id])).length).toBeGreaterThan(0);
  });
  it("لا تستطيع تعديل تقييم كتبه غيرها (لكن تستطيع إعادته لمسودة)", async () => {
    const [ev] = await as("hr", "select id from pe.evaluations where evaluator_id = $1 and status = 'submitted' limit 1", [U.s1]);
    expect(await as("hr", "update pe.evaluations set general_note = 'x' where id = $1 returning 1", [ev.id])).toHaveLength(0);
    await as("hr", "select pe.hr_reopen_evaluation($1)", [ev.id]);
    expect((await as("s1", "select status from pe.evaluations where id = $1", [ev.id]))[0].status).toBe("draft");
  });
  it("سجل العمليات يسجّل التعديلات، ولا أحد يكتب فيه أو يحذفه مباشرة", async () => {
    const rows = await as("hr", "select action, entity from pe.audit_log where entity in ('evaluations', 'answers', 'users')");
    expect(rows.some((r) => r.entity === "evaluations" && r.action === "update")).toBe(true);
    expect(rows.some((r) => r.entity === "answers" && r.action === "insert")).toBe(true);
    expect(rows.some((r) => r.entity === "users" && r.action === "update")).toBe(true);
    await expect(as("hr", "insert into pe.audit_log (action, entity) values ('x', 'y')")).rejects.toThrow(/permission denied/);
    await expect(as("hr", "delete from pe.audit_log")).rejects.toThrow(/permission denied/);
  });
});

describe("صلاحية البنود والأوزان", () => {
  it("موظف HR بدون الصلاحية لا يعدّل البنود ولا الأوزان ولا سلّم التقديرات", async () => {
    expect(await as("hr2", "update pe.questions set weight = 7 returning id")).toHaveLength(0);
    await expect(as("hr2", "insert into pe.questions (cycle_id, type, text, weight) values ($1, 'hr_to_employee', 'x', 1)", [CYCLE])).rejects.toThrow();
    await expect(as("hr2", "update pe.cycles set manager_weight = 80, hr_weight = 20 where id = $1", [CYCLE])).rejects.toMatchObject({ code: "42501" });
    expect(await as("hr2", "delete from pe.rating_scale returning 1")).toHaveLength(0);
  });
  it("ولا يمنحها لنفسه أو لغيره، ولا يغيّر كلمة مرور صاحبها", async () => {
    await expect(as("hr2", "update pe.users set can_manage_criteria = true where id = $1", [U.e5])).rejects.toMatchObject({ code: "42501" });
    await expect(as("hr2", "update pe.users set can_manage_criteria = true where id = $1", [U.hr2])).rejects.toThrow();
    await expect(as("hr2", "select pe.hr_set_password($1, 'NewPass123')", [U.hr])).rejects.toMatchObject({ code: "42501" });
    await expect(as("hr2", "select pe.hr_create_user('x@demo.local', 'x', 'employee', false, true, null, null, null, null, 'Demo@1234')")).rejects.toMatchObject({ code: "42501" });
  });
  it("الدورة الجديدة من غير صاحب الصلاحية تأخذ الأوزان الافتراضية، وتنسخ البنود", async () => {
    const [c] = await as("hr2", "insert into pe.cycles (name, kind, start_date, end_date, manager_weight, hr_weight) values ('دورة اختبار', 'other', '2030-01-01', '2030-12-31', 50, 50) returning id, manager_weight, hr_weight");
    expect([Number(c.manager_weight), Number(c.hr_weight)]).toEqual([90, 10]);
    const [{ n }] = await as("hr2", "select pe.copy_cycle_questions($1, $2) n", [c.id, CYCLE]);
    expect(n).toBeGreaterThan(10);
    await as("hr2", "delete from pe.cycles where id = $1", [c.id]);
  });
  it("صاحب الصلاحية يعدّل البنود والأوزان، ويمنح الصلاحية", async () => {
    expect(await as("hr", "update pe.questions set weight = weight where cycle_id = $1 returning id", [CYCLE])).not.toHaveLength(0);
    await as("hr", "update pe.cycles set manager_weight = 85, hr_weight = 15 where id = $1", [CYCLE]);
    await as("hr", "update pe.cycles set manager_weight = 90, hr_weight = 10 where id = $1", [CYCLE]);
    await as("hr", "update pe.users set can_manage_criteria = true where id = $1", [U.hr2]);
    expect((await as("hr2", "select * from pe.touch_session()"))[0].can_manage_criteria).toBe(true);
    await as("hr", "update pe.users set can_manage_criteria = false where id = $1", [U.hr2]);
  });
  it("لا أحد يغيّر صلاحياته أو مستواه بنفسه", async () => {
    await expect(as("hr", "update pe.users set can_manage_criteria = false where id = $1", [U.hr])).rejects.toThrow(/صلاحياتك/);
    await expect(as("hr", "update pe.users set level = 'director' where id = $1", [U.hr])).rejects.toThrow(/صلاحياتك/);
  });
});

describe("دورات التقييم", () => {
  it("لا يمكن بدء أو تعديل تقييم في دورة مغلقة", async () => {
    await expect(as("e3", ins("employee_to_manager"), [CLOSED, U.e3, U.m1])).rejects.toThrow();
  });
  it("بعد إغلاق الدورة تُقفل كل التقييمات حتى المسودات", async () => {
    const [ev] = await as("s1", "select id from pe.evaluations where status = 'draft' limit 1");
    await as("hr", "update pe.cycles set status = 'closed' where id = $1", [CYCLE]);
    expect(await as("s1", "update pe.answers set score = 50 where evaluation_id = $1 returning 1", [ev.id])).toHaveLength(0);
    await expect(as("hr", "update pe.questions set weight = 1 where cycle_id = $1", [CYCLE])).rejects.toThrow(/مغلقة/);
    await as("hr", "update pe.cycles set status = 'open' where id = $1", [CYCLE]);
  });
  it("بعد تاريخ النهاية لا يمكن التعديل حتى لو كانت الحالة مفتوحة", async () => {
    await admin.query("update pe.cycles set end_date = pe.today() - 1, start_date = pe.today() - 30 where id = $1", [CYCLE]);
    const [ev] = await as("s1", "select id from pe.evaluations where status = 'draft' limit 1");
    expect(await as("s1", "update pe.evaluations set general_note = 'x' where id = $1 returning 1", [ev.id])).toHaveLength(0);
    await admin.query("update pe.cycles set start_date = date_trunc('year', pe.today()), end_date = date_trunc('year', pe.today()) + interval '1 year - 1 day' where id = $1", [CYCLE]);
  });
  it("مجموع أوزان المجموعات لازم 100%", async () => {
    await expect(as("hr", "update pe.cycles set manager_weight = 80 where id = $1", [CYCLE])).rejects.toThrow();
  });
});
