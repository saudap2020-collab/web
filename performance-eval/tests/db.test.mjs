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
  hr: "a0000000-0000-0000-0000-000000000001",
  m1: "b0000000-0000-0000-0000-000000000001", m2: "b0000000-0000-0000-0000-000000000002",
  e1: "c0000000-0000-0000-0000-000000000001", e2: "c0000000-0000-0000-0000-000000000002",
  e3: "c0000000-0000-0000-0000-000000000003", e4: "c0000000-0000-0000-0000-000000000004",
  e5: "c0000000-0000-0000-0000-000000000005",
};
const EMAIL = { hr: "hr@demo.local", m1: "manager1@demo.local", m2: "manager2@demo.local", e1: "emp1@demo.local", e2: "emp2@demo.local", e3: "emp3@demo.local", e4: "emp4@demo.local", e5: "emp5@demo.local" };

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
    const rows = await as("e1", "select id from pe.users order by id");
    expect(rows.map((r) => r.id).sort()).toEqual([U.m1, U.e1].sort());
  });
  it("يرى تقييمه هو لمديره فقط، ولا يرى أي تقييم مكتوب عنه", async () => {
    const rows = await as("e1", "select evaluator_id, evaluatee_id, type from pe.evaluations");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ evaluator_id: U.e1, evaluatee_id: U.m1, type: "employee_to_manager" });
    expect(await as("e1", "select * from pe.evaluations where evaluatee_id = $1", [U.e1])).toHaveLength(0);
  });
  it("لا يرى إجابات تقييمات غيره", async () => {
    const rows = await as("e1", "select distinct evaluation_id from pe.answers");
    expect(rows).toHaveLength(1);
  });
  it("يرى أسئلة تقييم المدير فقط", async () => {
    const rows = await as("e1", "select distinct type from pe.questions");
    expect(rows.map((r) => r.type)).toEqual(["employee_to_manager"]);
  });
  it("لا يستطيع تقييم مدير غير مديره", async () => {
    await expect(as("e1", "insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id) values ($1, 'employee_to_manager', $2, $3)", [CYCLE, U.e1, U.m2])).rejects.toThrow();
  });
  it("لا يستطيع تقييم زميله أو انتحال مقيّم آخر", async () => {
    await expect(as("e1", "insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id) values ($1, 'manager_to_employee', $2, $3)", [CYCLE, U.e1, U.e2])).rejects.toThrow();
    await expect(as("e2", "insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id) values ($1, 'employee_to_manager', $2, $3)", [CYCLE, U.e1, U.m1])).rejects.toThrow();
  });
  it("لا يصل لنتائج HR ولا سجل العمليات", async () => {
    await expect(as("e1", "select * from pe.hr_cycle_results($1)", [CYCLE])).rejects.toMatchObject({ code: "42501" });
    expect(await as("e1", "select * from pe.audit_log")).toHaveLength(0);
  });
  it("لا يعدّل المستخدمين أو الأسئلة", async () => {
    expect(await as("e1", "update pe.users set full_name = 'x' where id = $1 returning id", [U.e1])).toHaveLength(0);
    expect(await as("e1", "update pe.questions set weight = 99 returning id")).toHaveLength(0);
    await expect(as("e1", "insert into pe.departments (name) values ('x')")).rejects.toThrow();
  });
  it("مسودة ثم إرسال نهائي، وبعدها لا تعديل", async () => {
    const [ev] = await as("e2", "insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id) values ($1, 'employee_to_manager', $2, $3) returning id", [CYCLE, U.e2, U.m1]);
    const qs = await as("e2", "select id from pe.questions where cycle_id = $1 and type = 'employee_to_manager'", [CYCLE]);
    await as("e2", "insert into pe.answers (evaluation_id, question_id, score) values ($1, $2, 90)", [ev.id, qs[0].id]);
    // إرسال قبل اكتمال الإجابات يُرفض
    await expect(as("e2", "update pe.evaluations set status = 'submitted' where id = $1", [ev.id])).rejects.toThrow(/بدون درجة/);
    for (const q of qs.slice(1)) await as("e2", "insert into pe.answers (evaluation_id, question_id, score, note) values ($1, $2, 75, 'ملاحظة')", [ev.id, q.id]);
    await as("e2", "update pe.evaluations set status = 'submitted' where id = $1", [ev.id]);
    // بعد الإرسال: الإجابات والتقييم مقفلة
    expect(await as("e2", "update pe.answers set score = 10 where evaluation_id = $1 returning 1", [ev.id])).toHaveLength(0);
    expect(await as("e2", "update pe.evaluations set general_note = 'x' where id = $1 returning 1", [ev.id])).toHaveLength(0);
    // المدير المُقيَّم لا يرى التقييم
    expect(await as("m1", "select * from pe.evaluations where id = $1", [ev.id])).toHaveLength(0);
    expect(await as("m1", "select * from pe.answers where evaluation_id = $1", [ev.id])).toHaveLength(0);
  });
});

describe("المدير", () => {
  it("يرى نفسه وموظفيه المباشرين فقط", async () => {
    const rows = await as("m1", "select id from pe.users");
    expect(rows.map((r) => r.id).sort()).toEqual([U.m1, U.e1, U.e2, U.e3].sort());
    expect(await as("m1", "select id from pe.users where id = any($1)", [[U.m2, U.e4, U.e5, U.hr]])).toHaveLength(0);
  });
  it("يرى تقييماته هو فقط (لا تقييم الموظفين له ولا تقييمات HR ولا المدير الآخر)", async () => {
    const rows = await as("m1", "select evaluator_id, type from pe.evaluations");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.evaluator_id === U.m1 && r.type === "manager_to_employee")).toBe(true);
  });
  it("لا يستطيع تقييم موظف مدير آخر", async () => {
    await expect(as("m1", "insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id) values ($1, 'manager_to_employee', $2, $3)", [CYCLE, U.m1, U.e4])).rejects.toThrow();
  });
  it("يقيّم موظفه المباشر", async () => {
    const r = await as("m1", "insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id) values ($1, 'manager_to_employee', $2, $3) returning id", [CYCLE, U.m1, U.e3]);
    expect(r).toHaveLength(1);
  });
  it("لا يرى النتائج النهائية", async () => {
    await expect(as("m1", "select * from pe.hr_cycle_results($1)", [CYCLE])).rejects.toMatchObject({ code: "42501" });
  });
  it("لا يستطيع إعادة فتح تقييم", async () => {
    const [ev] = await as("m1", "select id from pe.evaluations where status = 'submitted' limit 1");
    await expect(as("m1", "select pe.hr_reopen_evaluation($1)", [ev.id])).rejects.toMatchObject({ code: "42501" });
  });
});

describe("الموارد البشرية", () => {
  it("ترى جميع المستخدمين والتقييمات بكل أنواعها", async () => {
    expect((await as("hr", "select id from pe.users")).length).toBe(8);
    const types = await as("hr", "select distinct type from pe.evaluations order by type");
    expect(types.map((t) => t.type).sort()).toEqual(["employee_to_manager", "hr_to_employee", "manager_to_employee"]);
  });
  it("تحسب النتيجة النهائية حسب الأوزان (مثل ملف الإكسل)", async () => {
    const rows = await as("hr", "select * from pe.hr_cycle_results($1) where employee_id = $2", [CYCLE, U.e1]);
    // المدير: 8000/90 = 88.89 ، HR = 100 → 88.89×0.9 + 100×0.1 = 90
    expect(Number(rows[0].manager_score)).toBeCloseTo(88.89, 2);
    expect(Number(rows[0].hr_score)).toBe(100);
    expect(Number(rows[0].final_score)).toBeCloseTo(90, 2);
    expect(rows[0].rating).toBe("متميز");
  });
  it("تقييم الموظف لمديره نتيجة مستقلة للمدير", async () => {
    const rows = await as("hr", "select * from pe.hr_cycle_results($1) where employee_id = $2", [CYCLE, U.m2]);
    expect(Number(rows[0].as_manager_score)).toBe(92);
    expect(rows[0].final_score).toBeNull();
  });
  it("لا تستطيع تعديل تقييم كتبه غيرها (لكن تستطيع إعادته لمسودة)", async () => {
    const [ev] = await as("hr", "select id from pe.evaluations where evaluator_id = $1 and status = 'submitted' limit 1", [U.m1]);
    expect(await as("hr", "update pe.evaluations set general_note = 'x' where id = $1 returning 1", [ev.id])).toHaveLength(0);
    await as("hr", "select pe.hr_reopen_evaluation($1)", [ev.id]);
    expect((await as("m1", "select status from pe.evaluations where id = $1", [ev.id]))[0].status).toBe("draft");
  });
  it("تدير المستخدمين وربط المدير (والمدير لازم يكون بدور مدير)", async () => {
    await as("hr", "update pe.users set manager_id = $2 where id = $1", [U.e3, U.m2]);
    expect((await as("m2", "select id from pe.users where id = $1", [U.e3]))).toHaveLength(1);
    expect((await as("m1", "select id from pe.users where id = $1", [U.e3]))).toHaveLength(0);
    await expect(as("hr", "update pe.users set manager_id = $2 where id = $1", [U.e3, U.e1])).rejects.toThrow(/مدير/);
    await as("hr", "update pe.users set manager_id = $2 where id = $1", [U.e3, U.m1]);
  });
  it("سجل العمليات يسجّل التعديلات", async () => {
    const rows = await as("hr", "select action, entity from pe.audit_log where entity in ('evaluations', 'answers', 'users')");
    expect(rows.some((r) => r.entity === "evaluations" && r.action === "update")).toBe(true);
    expect(rows.some((r) => r.entity === "answers" && r.action === "insert")).toBe(true);
    expect(rows.some((r) => r.entity === "users" && r.action === "update")).toBe(true);
  });
  it("لا أحد يستطيع الكتابة في سجل العمليات أو حذفه مباشرة", async () => {
    await expect(as("hr", "insert into pe.audit_log (action, entity) values ('x', 'y')")).rejects.toThrow(/permission denied/);
    await expect(as("hr", "delete from pe.audit_log")).rejects.toThrow(/permission denied/);
  });
});

describe("دورات التقييم", () => {
  it("لا يمكن بدء أو تعديل تقييم في دورة مغلقة", async () => {
    await expect(as("e3", "insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id) values ($1, 'employee_to_manager', $2, $3)", [CLOSED, U.e3, U.m1])).rejects.toThrow();
  });
  it("بعد إغلاق الدورة تُقفل كل التقييمات حتى المسودات", async () => {
    const [ev] = await as("m1", "select id from pe.evaluations where status = 'draft' limit 1");
    await as("hr", "update pe.cycles set status = 'closed' where id = $1", [CYCLE]);
    expect(await as("m1", "update pe.answers set score = 50 where evaluation_id = $1 returning 1", [ev.id])).toHaveLength(0);
    await expect(as("hr", "update pe.questions set weight = 1 where cycle_id = $1", [CYCLE])).rejects.toThrow(/مغلقة/);
    await as("hr", "update pe.cycles set status = 'open' where id = $1", [CYCLE]);
  });
  it("بعد تاريخ النهاية لا يمكن التعديل حتى لو كانت الحالة مفتوحة", async () => {
    await admin.query("update pe.cycles set end_date = pe.today() - 1, start_date = pe.today() - 30 where id = $1", [CYCLE]);
    const [ev] = await as("m1", "select id from pe.evaluations where status = 'draft' limit 1");
    expect(await as("m1", "update pe.evaluations set general_note = 'x' where id = $1 returning 1", [ev.id])).toHaveLength(0);
    await admin.query("update pe.cycles set start_date = date_trunc('year', pe.today()), end_date = date_trunc('year', pe.today()) + interval '1 year - 1 day' where id = $1", [CYCLE]);
  });
  it("مجموع أوزان المجموعات لازم 100%", async () => {
    await expect(as("hr", "update pe.cycles set manager_weight = 80 where id = $1", [CYCLE])).rejects.toThrow();
  });
});
