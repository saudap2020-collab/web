// اختبارات تكامل قاعدة البيانات ضد Supabase محلي (supabase start)
// التشغيل: npm run test:db   (⚠️ يمسح كل المستخدمين — للقاعدة المحلية فقط)
import { test, beforeAll as before, afterAll } from "vitest";
import { sessionTotals } from "@/lib/hours";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const DB_URL = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";

const db = new pg.Client({ connectionString: DB_URL });
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });
const anonClient = () => createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const sql = (q, p) => db.query(q, p);

async function signUp(email, name) {
  const c = anonClient();
  const { data, error } = await c.auth.signUp({ email, password: "Passw0rd!123", options: { data: { full_name: name } } });
  assert.ifError(error);
  return { c, id: data.user.id };
}

let A, B, C; // A = أدمن (أول مستخدم)، B = موظف، C = موظف آخر

before(async () => {
  await db.connect();
  // قاعدة نظيفة
  await sql("delete from auth.users");
});

test("أول مستخدم يصير أدمن نشط، والباقي بانتظار الموافقة", async () => {
  A = await signUp("admin@test.local", "مدير النظام");
  B = await signUp("sara@test.local", "سارة");
  C = await signUp("fahad@test.local", "فهد");
  const { rows } = await sql("select full_name, role, status from public.profiles order by created_at");
  assert.deepEqual(rows, [
    { full_name: "مدير النظام", role: "admin", status: "active" },
    { full_name: "سارة", role: "employee", status: "pending" },
    { full_name: "فهد", role: "employee", status: "pending" },
  ]);
});

test("الحساب المعلّق ما يقدر يبدأ دوام ولا يشوف الفريق", async () => {
  const { error } = await B.c.rpc("start_work_session");
  assert.match(error?.message ?? "", /غير مفعّل/);
  const { data } = await B.c.from("team_directory").select("*");
  assert.equal(data.length, 0);
});

test("الموظف ما يقدر يرقّي نفسه أو يفعّل حسابه", async () => {
  const r1 = await B.c.from("profiles").update({ role: "admin" }).eq("id", B.id).select();
  assert.ok(r1.error, "توقعنا رفض تغيير الدور");
  const r2 = await B.c.from("profiles").update({ status: "active" }).eq("id", B.id).select();
  assert.ok(r2.error, "توقعنا رفض تغيير الحالة");
  // لكن يقدر يعدّل اسمه
  const r3 = await B.c.from("profiles").update({ full_name: "سارة أحمد" }).eq("id", B.id).select();
  assert.ifError(r3.error);
  assert.equal(r3.data[0].full_name, "سارة أحمد");
});

test("الأدمن يوافق (RLS يسمح للأدمن بتعديل الكل)", async () => {
  const { error } = await A.c.from("profiles").update({ status: "active" }).in("id", [B.id, C.id]);
  assert.ifError(error);
  const { rows } = await sql("select count(*)::int n from public.profiles where status = 'active'");
  assert.equal(rows[0].n, 3);
});

test("الموظف يشوف ملفه فقط، والكل يشوف الأسماء عبر team_directory بدون إيميل", async () => {
  const { data: profiles } = await B.c.from("profiles").select("*");
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].id, B.id);
  const { data: dir } = await B.c.from("team_directory").select("*");
  assert.equal(dir.length, 3);
  assert.ok(!("email" in dir[0]), "الإيميل لازم ما يظهر في دليل الفريق");
  // anon ما يشوف شيء
  const { data: anonDir } = await anonClient().from("team_directory").select("*");
  assert.ok(!anonDir || anonDir.length === 0);
});

test("آخر أدمن ما يمكن تنزيله", async () => {
  const { error } = await admin.from("profiles").update({ role: "employee" }).eq("id", A.id);
  assert.match(error?.message ?? "", /آخر مدير/);
});

test("جلسة عمل: بدء، تغيّر حالات، إنهاء — والموظف ما يقدر يكتب مباشرة", async () => {
  const { data: s, error } = await B.c.rpc("start_work_session", { p_status: "available" });
  assert.ifError(error);
  assert.ok(s.id);
  // بدء ثاني يرجع نفس الجلسة
  const { data: s2 } = await B.c.rpc("start_work_session");
  assert.equal(s2.id, s.id);

  for (const st of ["away", "away", "in_meeting", "available"]) {
    const { error: e } = await B.c.rpc("set_session_status", { p_status: st });
    assert.ifError(e);
  }
  const { rows: periods } = await sql(
    "select status from public.status_periods where session_id = $1 order by started_at, id",
    [s.id],
  );
  // "away" المكررة ما تنشئ فترة جديدة
  assert.deepEqual(periods.map((p) => p.status), ["available", "away", "in_meeting", "available"]);

  // تزوير الوقت مباشرة مرفوض (RLS)
  const { data: forged } = await B.c.from("work_sessions").update({ started_at: "2020-01-01" }).eq("id", s.id).select();
  assert.equal(forged.length, 0);

  // الموظف الآخر ما يشوف جلسات سارة
  const { data: others } = await C.c.from("work_sessions").select("*");
  assert.equal(others.length, 0);

  const { data: ended, error: endErr } = await B.c.rpc("end_work_session");
  assert.ifError(endErr);
  assert.equal(ended.ended_reason, "manual");
  const { rows: open } = await sql("select count(*)::int n from public.status_periods where session_id=$1 and ended_at is null", [s.id]);
  assert.equal(open[0].n, 0);
});

test("حساب الساعات من قاعدة البيانات: الصافي = الجلسة − بعيد", async () => {
  // جلسة 2 ساعة فيها 30 دقيقة بعيد (نبنيها بأوقات ثابتة)
  const { rows } = await sql(
    `insert into public.work_sessions (user_id, started_at, ended_at, last_heartbeat, ended_reason)
     values ($1, now() - interval '3 hours', now() - interval '1 hour', now() - interval '1 hour', 'manual') returning id, started_at`,
    [C.id],
  );
  const sid = rows[0].id;
  await sql(
    `insert into public.status_periods (session_id, user_id, status, started_at, ended_at) values
     ($1,$2,'available', now() - interval '3 hours', now() - interval '2 hours'),
     ($1,$2,'away', now() - interval '2 hours', now() - interval '90 minutes'),
     ($1,$2,'available', now() - interval '90 minutes', now() - interval '1 hour')`,
    [sid, C.id],
  );
  const { data: sess } = await C.c.from("work_sessions").select("*").eq("id", sid).single();
  const { data: per } = await C.c.from("status_periods").select("*").eq("session_id", sid);
  const t = sessionTotals(sess, per);
  assert.equal(Math.round(t.grossSec), 7200);
  assert.equal(Math.round(t.idleSec), 1800);
  assert.equal(Math.round(t.netSec), 5400);
});

test("الإغلاق التلقائي: انقطاع heartbeat > 15 دقيقة يقفل الجلسة عند آخر heartbeat", async () => {
  const { data: s } = await C.c.rpc("start_work_session", { p_status: "available" });
  // نرجّع الوقت: الجلسة بدأت قبل ساعة وآخر نبضة قبل 20 دقيقة
  await sql(
    `update public.work_sessions set started_at = now() - interval '60 minutes', last_heartbeat = now() - interval '20 minutes' where id = $1`,
    [s.id],
  );
  await sql(`update public.status_periods set started_at = now() - interval '60 minutes' where session_id = $1`, [s.id]);

  // جلسة ثانية حديثة (لازم ما تنقفل)
  const { data: fresh } = await B.c.rpc("start_work_session");

  // نفس الاستدعاء اللي يسويه pg_cron / Vercel Cron
  const { data: closed, error } = await admin.rpc("close_stale_sessions");
  assert.ifError(error);
  assert.equal(closed, 1);

  const { rows } = await sql(
    `select ended_reason, ended_at = last_heartbeat as at_last_hb from public.work_sessions where id = $1`,
    [s.id],
  );
  assert.deepEqual(rows[0], { ended_reason: "auto_closed", at_last_hb: true });
  const { rows: per } = await sql(
    `select bool_and(ended_at is not null) all_closed, max(ended_at) = (select last_heartbeat from public.work_sessions where id=$1) ok
     from public.status_periods where session_id=$1`,
    [s.id],
  );
  assert.deepEqual(per[0], { all_closed: true, ok: true });

  const { rows: f } = await sql(`select ended_at from public.work_sessions where id=$1`, [fresh.id]);
  assert.equal(f[0].ended_at, null);
});

test("الموظف العادي ما يقدر يستدعي close_stale_sessions", async () => {
  const { error } = await B.c.rpc("close_stale_sessions");
  assert.ok(error);
});

test("heartbeat بعد انقطاع طويل يرجع null ويقفل الجلسة (ما تنحيا)", async () => {
  await sql(`update public.work_sessions set last_heartbeat = now() - interval '16 minutes' where user_id=$1 and ended_at is null`, [B.id]);
  const { data, error } = await B.c.rpc("heartbeat");
  assert.ifError(error);
  assert.ok(!data || !data.id);
  const { rows } = await sql(`select ended_reason from public.work_sessions where user_id=$1 order by started_at desc limit 1`, [B.id]);
  assert.equal(rows[0].ended_reason, "auto_closed");
});

test("record_idle_gap: رجوع بعد نوم الجهاز يسجّل «بعيد» بأثر رجعي", async () => {
  // جلسة بدأت قبل 30 دقيقة، الخمول بدأ قبل 15 دقيقة، والموظف رجع الحين
  await sql(`update public.status_periods set ended_at = now() where user_id=$1 and ended_at is null`, [B.id]);
  await sql(`update public.work_sessions set ended_at = now(), ended_reason='manual' where user_id=$1 and ended_at is null`, [B.id]);
  const { data: s, error: e0 } = await B.c.rpc("start_work_session", { p_status: "available" });
  assert.ifError(e0);
  await sql(`update public.work_sessions set started_at = now() - interval '30 minutes' where id=$1`, [s.id]);
  await sql(`update public.status_periods set started_at = now() - interval '30 minutes' where session_id=$1`, [s.id]);

  const { error } = await B.c.rpc("record_idle_gap", {
    p_since: new Date(Date.now() - 15 * 60_000).toISOString(),
    p_until: new Date().toISOString(),
  });
  assert.ifError(error);

  const { rows } = await sql(
    `select status, round(extract(epoch from coalesce(ended_at, now()) - started_at) / 60) mins, ended_at is null open
       from public.status_periods where session_id=$1 order by started_at`,
    [s.id],
  );
  assert.deepEqual(rows.map((r) => [r.status, Number(r.mins), r.open]), [
    ["available", 15, false],
    ["away", 15, false],
    ["available", 0, true],
  ]);

  // الساعات: 30 دقيقة جلسة − 15 بعيد = 15 صافي
  const { data: sess } = await B.c.from("work_sessions").select("*").eq("id", s.id).single();
  const { data: per } = await B.c.from("status_periods").select("*").eq("session_id", s.id);
  const t = sessionTotals(sess, per);
  assert.equal(Math.round(t.idleSec / 60), 15);
  assert.equal(Math.round(t.netSec / 60), 15);
});

test("record_idle_gap: خمول مستمر + set_session_status(away) بأي ترتيب = فترة «بعيد» وحدة ببدايتها الحقيقية", async () => {
  await B.c.rpc("end_work_session");
  const { data: s } = await B.c.rpc("start_work_session");
  await sql(`update public.work_sessions set started_at = now() - interval '10 minutes' where id=$1`, [s.id]);
  await sql(`update public.status_periods set started_at = now() - interval '10 minutes' where session_id=$1`, [s.id]);
  await B.c.rpc("set_session_status", { p_status: "away" });
  const { error } = await B.c.rpc("record_idle_gap", { p_since: new Date(Date.now() - 3 * 60_000).toISOString(), p_until: null });
  assert.ifError(error);
  await B.c.rpc("set_session_status", { p_status: "away" }); // مكررة = بدون تأثير
  await B.c.rpc("set_session_status", { p_status: "available" });
  const { rows } = await sql(
    `select status, round(extract(epoch from coalesce(ended_at, now()) - started_at)/60) m
       from public.status_periods where session_id=$1 order by started_at`,
    [s.id],
  );
  assert.deepEqual(rows.map((r) => [r.status, Number(r.m)]), [["available", 7], ["away", 3], ["available", 0]]);
});

test("record_idle_gap: «في اجتماع» يغلب الخمول، وما يتجاوز حدود الجلسة أو المستقبل", async () => {
  await B.c.rpc("end_work_session");
  const { data: s } = await B.c.rpc("start_work_session");
  await B.c.rpc("set_session_status", { p_status: "in_meeting" });
  await B.c.rpc("record_idle_gap", { p_since: new Date(Date.now() - 60_000).toISOString(), p_until: null });
  const { rows } = await sql(`select status from public.status_periods where session_id=$1 and ended_at is null`, [s.id]);
  assert.equal(rows[0].status, "in_meeting");

  await B.c.rpc("set_session_status", { p_status: "available" });
  const { error } = await B.c.rpc("record_idle_gap", { p_since: "2000-01-01T00:00:00Z", p_until: "2999-01-01T00:00:00Z" });
  assert.ifError(error);
  const { rows: r2 } = await sql(
    `select bool_and(sp.started_at >= ws.started_at and coalesce(sp.ended_at, now()) <= now()) ok,
            count(*) filter (where sp.ended_at is null) open_count
       from public.status_periods sp join public.work_sessions ws on ws.id = sp.session_id where ws.id=$1`,
    [s.id],
  );
  assert.equal(r2[0].ok, true);
  assert.equal(Number(r2[0].open_count), 1);
});

test("record_idle_gap: الحساب المعلّق أو بدون تسجيل ما يقدر يستدعيها", async () => {
  const { error } = await anonClient().rpc("record_idle_gap", { p_since: new Date().toISOString() });
  assert.ok(error);
});

test("pg_cron مجدول كل 5 دقائق", async () => {
  const { rows } = await sql(`select schedule, command from cron.job where jobname = 'close-stale-work-sessions'`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].schedule, "*/5 * * * *");
  assert.match(rows[0].command, /close_stale_sessions/);
});

test("الأدمن يعدّل جلسة ويتسجل مين ومتى، والفترات تنقص على الحدود الجديدة", async () => {
  const { rows } = await sql(`select id, started_at from public.work_sessions where user_id=$1 and ended_reason='auto_closed' limit 1`, [C.id]);
  const s = rows[0];
  const newEnd = new Date(new Date(s.started_at).getTime() + 30 * 60_000).toISOString();
  // الموظف ما يقدر
  const denied = await C.c.rpc("admin_edit_session", { p_session_id: s.id, p_started_at: s.started_at, p_ended_at: newEnd });
  assert.match(denied.error?.message ?? "", /للمدير فقط/);

  const { data, error } = await A.c.rpc("admin_edit_session", {
    p_session_id: s.id,
    p_started_at: s.started_at,
    p_ended_at: newEnd,
    p_note: "نسي ينهي الدوام",
  });
  assert.ifError(error);
  assert.equal(data.ended_reason, "admin_edit");
  assert.equal(data.edited_by, A.id);
  assert.ok(data.edited_at);
  const { rows: per } = await sql(`select max(ended_at) m from public.status_periods where session_id=$1`, [s.id]);
  assert.equal(new Date(per[0].m).toISOString(), newEnd);
  const { rows: log } = await sql(`select edited_by, note from public.session_edit_log where session_id=$1`, [s.id]);
  assert.deepEqual(log[0], { edited_by: A.id, note: "نسي ينهي الدوام" });
});

test("Realtime: سياسات قناة office موجودة", async () => {
  const { rows } = await sql(`select policyname from pg_policies where schemaname='realtime' and tablename='messages' order by 1`);
  assert.equal(rows.length, 2);
});

afterAll(() => db.end());
