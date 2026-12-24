// اختبار شامل عبر HTTP على التطبيق وهو يعمل (الصفحات + الـ API) للتأكد من الصلاحيات وعدم تسريب البيانات.
// الاستخدام: (بعد npm run db:setup -- --reset --seed و npm start)
//   BASE_URL=http://localhost:3000 ADMIN_DATABASE_URL=... node tests/e2e.mjs
import assert from "node:assert/strict";
import pg from "pg";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const admin = new pg.Client({ connectionString: process.env.ADMIN_DATABASE_URL ?? "postgres://postgres@127.0.0.1:54329/postgres" });
await admin.connect();
const CYCLE = "e0000000-0000-0000-0000-000000000001";
const U = {
  ceo: "b0000000-0000-0000-0000-000000000000", hr: "a0000000-0000-0000-0000-000000000001",
  m1: "b0000000-0000-0000-0000-000000000001", m2: "b0000000-0000-0000-0000-000000000002", s1: "b0000000-0000-0000-0000-000000000003",
  e1: "c0000000-0000-0000-0000-000000000001", e3: "c0000000-0000-0000-0000-000000000003", e4: "c0000000-0000-0000-0000-000000000004",
};
const evalId = async (type, evaluator, evaluatee) =>
  (await admin.query("select id from pe.evaluations where cycle_id = $1 and type = $2 and evaluator_id = $3 and evaluatee_id = $4", [CYCLE, type, evaluator, evaluatee])).rows[0]?.id;

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("✓", name); }
  catch (e) { console.error("✗", name, "\n ", e.message); process.exitCode = 1; }
}

async function login(email) {
  const r = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ email, password: "Demo@1234" }) });
  assert.equal(r.status, 200, `login ${email}`);
  const cookie = r.headers.get("set-cookie").split(";")[0];
  const req = (path, init = {}) => fetch(BASE + path, { redirect: "manual", ...init, headers: { cookie, origin: BASE, "content-type": "application/json", ...(init.headers ?? {}) } });
  return {
    get: (p) => req(p),
    send: (p, method, body) => req(p, { method, body: body === undefined ? undefined : JSON.stringify(body) }),
    html: async (p) => (await req(p)).text(),
  };
}

const hr = await login("hr@demo.local");
const hr2 = await login("hr2@demo.local");
const m1 = await login("manager1@demo.local");
const s1 = await login("section1@demo.local");
const e1 = await login("emp1@demo.local");
const e3 = await login("emp3@demo.local");

const ids = {
  s1_e1: await evalId("manager_to_employee", U.s1, U.e1),
  m1_s1: await evalId("manager_to_employee", U.m1, U.s1),
  m2_e4: await evalId("manager_to_employee", U.m2, U.e4),
  hr_e1: await evalId("hr_to_employee", U.hr, U.e1),
  e1_s1: await evalId("employee_to_manager", U.e1, U.s1),
  s1_m1: await evalId("employee_to_manager", U.s1, U.m1),
};

await test("بدون دخول: API ترجع 401 والصفحات تحوّل لتسجيل الدخول", async () => {
  assert.equal((await fetch(`${BASE}/api/evaluations`)).status, 401);
  const r = await fetch(`${BASE}/dashboard`, { redirect: "manual" });
  assert.equal(r.status, 307);
  assert.match(r.headers.get("location"), /\/login/);
});

await test("دخول بكلمة مرور خاطئة يرفض", async () => {
  const r = await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "emp2@demo.local", password: "x" }) });
  assert.equal(r.status, 401);
});

await test("الموظف: 403 على التقييمات المكتوبة عنه وتقييمات غيره", async () => {
  for (const id of [ids.s1_e1, ids.hr_e1, ids.m2_e4, ids.s1_m1]) assert.equal((await e1.get(`/api/evaluations/${id}`)).status, 403);
  assert.equal((await e1.get(`/evaluations/${ids.s1_e1}`)).status, 403);
  assert.equal((await e1.get(`/api/evaluations/00000000-0000-0000-0000-000000000000`)).status, 403);
  assert.equal((await e1.get(`/api/evaluations/${ids.e1_s1}`)).status, 200);
});

await test("الموظف: 403 على كل صفحات وواجهات HR والتصدير", async () => {
  for (const p of ["/hr/reports", "/hr/users", "/hr/audit", "/hr/evaluations", "/hr/cycles", `/hr/employees/${U.e1}`, "/criteria"])
    assert.equal((await e1.get(p)).status, 403, p);
  for (const p of [`/api/hr/results?cycle=${CYCLE}`, `/api/hr/reports/export?cycle=${CYCLE}&format=xlsx`, `/api/hr/reports/export?cycle=${CYCLE}&format=pdf`, "/api/hr/users"])
    assert.equal((await e1.get(p)).status, 403, p);
  assert.equal((await e1.send("/api/hr/users", "POST", { email: "x@x.x", full_name: "xx", level: "employee", is_hr: true, password: "Abc12345" })).status, 403);
});

await test("الموظف: لا يستطيع تقييم مدير غير مديره (403)", async () => {
  assert.equal((await e1.send("/api/evaluations", "POST", { cycleId: CYCLE, evaluateeId: U.m1, type: "employee_to_manager" })).status, 403);
  assert.equal((await e1.send("/api/evaluations", "POST", { cycleId: CYCLE, evaluateeId: U.e3, type: "hr_to_employee" })).status, 403);
  assert.equal((await e1.send("/api/evaluations", "POST", { cycleId: CYCLE, evaluateeId: U.e3, type: "manager_to_employee" })).status, 403);
});

await test("الموظف: الصفحات لا تحتوي أسماء أو نتائج خارج صلاحيته", async () => {
  const html = (await e1.html("/dashboard")) + (await e1.html("/evaluations"));
  assert.match(html, /ياسر العنزي/);
  for (const name of ["خالد الشمري", "سارة العتيبي", "لمى المطيري", "فهد السبيعي", "ريم الحربي", "عبدالله الزهراني", "نورة القحطاني", "عبدالرحمن السالم"]) assert.doesNotMatch(html, new RegExp(name), name);
  assert.doesNotMatch(html, /88\.89/); // نتيجته من مديره
});

await test("مدير القسم: يقيّم موظفيه ومديره فقط، و403 على غيرها", async () => {
  const html = await s1.html("/dashboard");
  for (const n of ["محمد الدوسري", "ريم الحربي", "خالد الشمري"]) assert.match(html, new RegExp(n));
  for (const n of ["لمى المطيري", "فهد السبيعي", "سارة العتيبي", "عبدالله الزهراني"]) assert.doesNotMatch(html, new RegExp(n));
  for (const id of [ids.e1_s1, ids.hr_e1, ids.m2_e4, ids.m1_s1]) assert.equal((await s1.get(`/api/evaluations/${id}`)).status, 403);
  assert.equal((await s1.get(`/api/evaluations/${ids.s1_m1}`)).status, 200);
  assert.equal((await s1.get(`/api/hr/results?cycle=${CYCLE}`)).status, 403);
  assert.equal((await s1.send("/api/evaluations", "POST", { cycleId: CYCLE, evaluateeId: U.e4, type: "manager_to_employee" })).status, 403);
});

await test("مدير الإدارة: يرى مرؤوسيه المباشرين فقط (لا موظفي مدير القسم)", async () => {
  const html = await m1.html("/dashboard");
  for (const n of ["ياسر العنزي", "عبدالله الزهراني", "عبدالرحمن السالم"]) assert.match(html, new RegExp(n));
  for (const n of ["محمد الدوسري", "ريم الحربي", "لمى المطيري", "سارة العتيبي"]) assert.doesNotMatch(html, new RegExp(n));
  for (const id of [ids.s1_m1, ids.s1_e1, ids.hr_e1]) assert.equal((await m1.get(`/api/evaluations/${id}`)).status, 403);
  const list = await (await m1.get("/api/evaluations")).json();
  assert.ok(list.evaluations.length > 0);
  assert.equal((await m1.get("/criteria")).status, 403);
});

await test("صلاحية البنود والأوزان: لصاحبها فقط حتى لو كان الشخص HR", async () => {
  assert.equal((await hr2.get("/criteria")).status, 403);
  assert.equal((await hr2.send(`/api/criteria/cycles/${CYCLE}/weights`, "PUT", { manager_weight: 80, hr_weight: 20 })).status, 403);
  assert.equal((await hr2.send(`/api/criteria/cycles/${CYCLE}/questions`, "POST", { type: "hr_to_employee", text: "x", weight: 1 })).status, 403);
  assert.equal((await hr2.send("/api/criteria/scale", "PUT", { scale: [] })).status, 403);
  assert.equal((await hr2.get(`/api/criteria/cycles/${CYCLE}/template`)).status, 403);
  assert.equal((await hr.get("/criteria")).status, 200);
  assert.equal((await hr.send(`/api/criteria/cycles/${CYCLE}/weights`, "PUT", { manager_weight: 90, hr_weight: 10 })).status, 200);
  assert.equal((await hr.get(`/api/criteria/cycles/${CYCLE}/template`)).status, 200);
  // HR بدون الصلاحية تدير الدورات (وليس الأوزان)
  assert.equal((await hr2.get("/hr/cycles")).status, 200);
});

await test("HR: ترى كل التقييمات والنتائج وتصدّر Excel وPDF", async () => {
  for (const id of Object.values(ids)) assert.equal((await hr.get(`/api/evaluations/${id}`)).status, 200);
  const res = await (await hr.get(`/api/hr/results?cycle=${CYCLE}`)).json();
  const mohammed = res.results.find((r) => r.employee_id === U.e1);
  assert.equal(mohammed.final_score, 90);
  assert.ok(!res.results.some((r) => r.employee_id === U.hr), "HR لا ترى نتيجتها");
  const x = await hr.get(`/api/hr/reports/export?cycle=${CYCLE}&format=xlsx`);
  assert.equal(x.status, 200);
  assert.match(x.headers.get("content-type"), /spreadsheet/);
  const p = await hr.get(`/api/hr/reports/export?cycle=${CYCLE}&format=pdf`);
  assert.equal(p.status, 200);
  assert.equal(Buffer.from(await p.arrayBuffer()).subarray(0, 4).toString(), "%PDF");
});

await test("HR: لا تستطيع تعديل تقييم كتبه مدير (403)", async () => {
  assert.equal((await hr.send(`/api/evaluations/${ids.s1_e1}`, "PUT", { answers: [] })).status, 403);
});

await test("مسار كامل: بدء → حفظ مسودة → إرسال نهائي → مقفل", async () => {
  const start = await e3.send("/api/evaluations", "POST", { cycleId: CYCLE, evaluateeId: U.m1, type: "employee_to_manager" });
  assert.equal(start.status, 200);
  const { id } = await start.json();
  const ev = await (await e3.get(`/api/evaluations/${id}`)).json();
  const draft = await e3.send(`/api/evaluations/${id}`, "PUT", { answers: [{ questionId: ev.questions[0].id, score: 70, note: "جيد" }] });
  assert.equal(draft.status, 200);
  assert.equal((await draft.json()).status, "draft");
  assert.equal((await e3.send(`/api/evaluations/${id}`, "PUT", { answers: [], submit: true })).status, 400); // ناقص
  assert.equal((await e3.send(`/api/evaluations/${id}`, "PUT", { answers: [{ questionId: ev.questions[0].id, score: 150 }] })).status, 400);
  const all = ev.questions.map((q) => ({ questionId: q.id, score: 80 }));
  const sub = await e3.send(`/api/evaluations/${id}`, "PUT", { answers: all, submit: true });
  assert.equal(sub.status, 200);
  assert.equal((await sub.json()).status, "submitted");
  assert.equal((await e3.send(`/api/evaluations/${id}`, "PUT", { answers: all })).status, 409);
  // المدير المُقيَّم لا يرى التقييم
  assert.equal((await m1.get(`/api/evaluations/${id}`)).status, 403);
  // وصار مسجلاً في سجل العمليات
  const { rows } = await admin.query("select count(*)::int n from pe.audit_log where entity = 'evaluations' and entity_id = $1", [id]);
  assert.ok(rows[0].n >= 2);
});

await test("حماية CSRF: طلب تعديل من موقع آخر يرفض", async () => {
  const r = await fetch(`${BASE}/api/evaluations`, { method: "POST", headers: { origin: "https://evil.example", cookie: "x" } });
  assert.ok([401, 403].includes(r.status));
  const cookie = (await fetch(`${BASE}/api/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "emp2@demo.local", password: "Demo@1234" }) })).headers.get("set-cookie").split(";")[0];
  const r2 = await fetch(`${BASE}/api/evaluations`, { method: "POST", headers: { origin: "https://evil.example", cookie, "content-type": "application/json" }, body: JSON.stringify({ cycleId: CYCLE, evaluateeId: U.s1, type: "employee_to_manager" }) });
  assert.equal(r2.status, 403);
});

await test("تسجيل الخروج يلغي الجلسة في قاعدة البيانات", async () => {
  const u = await login("emp4@demo.local");
  assert.equal((await u.get("/api/evaluations")).status, 200);
  await u.send("/api/auth/logout", "POST");
  assert.equal((await u.get("/api/evaluations")).status, 401);
});

console.log(`\n${passed} اختبار ناجح`);
await admin.end();
