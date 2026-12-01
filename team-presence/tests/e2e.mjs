// اختبار شامل من المتصفح (Playwright) لمتصفحَين منفصلين ضد Supabase المحلي.
// المتطلبات: supabase start + npm run build && npm start (بإعدادات .env.local مع
//   NEXT_PUBLIC_IDLE_TIMEOUT_SECONDS=20 و NEXT_PUBLIC_HEARTBEAT_SECONDS=10 لتسريع الاختبار)
// التشغيل: npm run test:e2e   (⚠️ يمسح كل المستخدمين في القاعدة المحلية)
import { createRequire } from "node:module";
// playwright: من node_modules إن وُجد، أو النسخة المثبتة على الجهاز
const { chromium } = createRequire(import.meta.url)("playwright");
import pg from "pg";
import assert from "node:assert/strict";
import fs from "node:fs";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const DB_URL = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const CRON_SECRET = process.env.CRON_SECRET ?? "local-test-secret";
const SHOTS = process.env.E2E_SHOTS ?? "test-results";
const PASSWORD = "Passw0rd!123";

fs.mkdirSync(SHOTS, { recursive: true });
const db = new pg.Client({ connectionString: DB_URL });
await db.connect();
const sql = (q, p) => db.query(q, p);

let step = 0;
const results = [];
async function check(name, fn) {
  step++;
  const t = Date.now();
  try {
    await fn();
    results.push({ ok: true, name });
    console.log(`✅ ${step}. ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  } catch (e) {
    results.push({ ok: false, name });
    console.log(`❌ ${step}. ${name}\n   ${e.stack?.split("\n").slice(0, 4).join("\n   ")}`);
    throw e;
  }
}

const card = (page, name) => page.locator('[data-testid="member-card"]', { hasText: name });
async function expectStatus(page, name, status, timeout = 45_000) {
  await card(page, name).and(page.locator(`[data-status="${status}"]`)).waitFor({ timeout });
}
async function setStatus(page, value) {
  await page.getByTestId("status-picker").first().click();
  await page.getByTestId(`status-option-${value}`).click();
}
async function signup(page, name, email) {
  await page.goto(`${BASE}/signup`);
  await page.fill("#full_name", name);
  await page.fill("#email", email);
  await page.fill("#password", PASSWORD);
  await page.fill("#confirm", PASSWORD);
  await page.click('button[type="submit"]');
}
async function login(page, email, password = PASSWORD) {
  await page.goto(`${BASE}/login`);
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click('button[type="submit"]');
}
async function latestMailLink(to, subjectRe) {
  for (let i = 0; i < 30; i++) {
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent("to:" + to)}`)).json();
    const msg = list.messages?.find((m) => subjectRe.test(m.Subject));
    if (msg) {
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json();
      const m = /href="([^"]+)"/.exec(full.HTML);
      return m[1].replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("ما وصل إيميل إلى " + to);
}

// ----------------------------------------------------------------------------
await sql("delete from auth.users");
await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });

const browser = await chromium.launch();
const ctxA = await browser.newContext({ locale: "ar-SA", timezoneId: "Asia/Riyadh", viewport: { width: 1280, height: 800 } });
const ctxB = await browser.newContext({ locale: "ar-SA", timezoneId: "Asia/Riyadh", viewport: { width: 1280, height: 800 } });
const A = await ctxA.newPage();
let B = await ctxB.newPage();

try {
  await check("الصفحات المحمية تحوّل لتسجيل الدخول", async () => {
    await A.goto(`${BASE}/dashboard`);
    await A.waitForURL(/\/login\?next=%2Fdashboard/);
    const res = await A.request.get(`${BASE}/admin/reports/export`, { maxRedirects: 0 });
    assert.equal(res.status(), 307);
  });

  await check("أول مستخدم يسجّل يصير أدمن ويدخل اللوحة مباشرة", async () => {
    await signup(A, "نورة المديرة", "noura@test.local");
    await A.waitForURL(/\/dashboard/);
    await A.getByRole("link", { name: "المستخدمين" }).waitFor();
    const { rows } = await sql("select role, status from public.profiles");
    assert.deepEqual(rows, [{ role: "admin", status: "active" }]);
  });

  await check("المستخدم الثاني «بانتظار الموافقة» وما يقدر يدخل اللوحة", async () => {
    await signup(B, "سارة الموظفة", "sara@test.local");
    await B.waitForURL(/\/pending/);
    await B.goto(`${BASE}/dashboard`);
    await B.waitForURL(/\/pending/);
    await B.screenshot({ path: `${SHOTS}/02-pending.png` });
  });

  await check("الأدمن يوافق من /admin/users", async () => {
    await A.goto(`${BASE}/admin/users`);
    const row = A.locator('[data-testid="user-row"][data-email="sara@test.local"]');
    await row.getByTestId("approve-user").click();
    await A.locator('[data-testid="user-row"][data-email="sara@test.local"][data-status="active"]').waitFor();
    await A.screenshot({ path: `${SHOTS}/03-admin-users.png` });
  });

  await check("بعد الموافقة الموظف يدخل اللوحة، وصفحات الأدمن محمية عنه", async () => {
    await B.reload();
    await B.waitForURL(/\/dashboard/);
    await B.goto(`${BASE}/admin/users`);
    await B.waitForURL(/\/dashboard/);
    const res = await B.request.get(`${BASE}/admin/reports/export`, { maxRedirects: 0 });
    assert.notEqual(res.status(), 200);
    assert.equal(await B.getByRole("link", { name: "المستخدمين" }).count(), 0);
  });

  await check("الحضور اللحظي: كل متصفح يشوف الثاني «متاح»", async () => {
    await A.goto(`${BASE}/dashboard`);
    await B.goto(`${BASE}/dashboard`);
    await expectStatus(A, "سارة الموظفة", "available");
    await expectStatus(B, "نورة المديرة", "available");
  });

  await check("تغيير الحالة اليدوية ينعكس لحظياً: لا تزعج ← في اجتماع ← برجع بعد شوي ← تلقائي", async () => {
    for (const s of ["dnd", "in_meeting", "brb"]) {
      await setStatus(B, s);
      await expectStatus(A, "سارة الموظفة", s);
    }
    await setStatus(B, "auto");
    await expectStatus(A, "سارة الموظفة", "available");
  });

  await check("رسالة الحالة تظهر عند الزميل", async () => {
    await B.getByTestId("status-picker").first().click();
    await B.getByTestId("status-message-open").click();
    await B.getByTestId("status-message-input").fill("أشتغل على تقرير الربع");
    await B.getByTestId("status-message-save").click();
    await card(A, "سارة الموظفة").getByTestId("member-message").filter({ hasText: "أشتغل على تقرير الربع" }).waitFor({ timeout: 10_000 });
    await setStatus(B, "dnd");
    await expectStatus(A, "سارة الموظفة", "dnd");
    await A.screenshot({ path: `${SHOTS}/04-dashboard-dnd.png` });
    await setStatus(B, "auto");
  });

  await check("الفلتر والبحث في لوحة الفريق", async () => {
    await A.getByTestId("filter-available").click();
    await card(A, "سارة الموظفة").waitFor();
    await A.getByTestId("filter-offline").click();
    assert.equal(await card(A, "سارة الموظفة").count(), 0);
    await A.getByTestId("filter-all").click();
    await A.getByTestId("team-search").fill("ساره"); // تطبيع ة/ه
    await A.waitForTimeout(200);
    assert.equal(await A.getByTestId("member-card").count(), 1);
    await A.getByTestId("team-search").fill("");
  });

  let sessionId;
  await check("بدء الدوام: يتسجل work_session والعداد يشتغل", async () => {
    await B.getByTestId("start-shift").click();
    await B.getByTestId("shift-timer").waitFor();
    const t1 = await B.getByTestId("shift-timer").textContent();
    await B.waitForTimeout(2100);
    const t2 = await B.getByTestId("shift-timer").textContent();
    assert.notEqual(t1, t2, "العداد لازم يتحرك");
    const { rows } = await sql("select id from public.work_sessions where ended_at is null");
    assert.equal(rows.length, 1);
    sessionId = rows[0].id;
  });

  await check("كشف الخمول: بدون حركة تصير «بعيد»، وترجع «متاح» مع أول حركة", async () => {
    // مدة الخمول في هذا البناء 20 ثانية (NEXT_PUBLIC_IDLE_TIMEOUT_SECONDS)
    // في متصفح الموظف نفسه: تتحول خلال ~20 ثانية
    await B.getByTestId("status-picker").first().filter({ hasText: "بعيد" }).waitFor({ timeout: 30_000 });
    // عند الزميل (قد يتأخر حتى 30 ثانية بسبب حد Realtime: 5 تحديثات/30ث)
    await expectStatus(A, "سارة الموظفة", "away");
    // تغيّر الصفحة تحت مؤشر ثابت لا يرجّعه "متاح"
    await B.waitForTimeout(3000);
    assert.equal(await B.getByTestId("status-picker").first().filter({ hasText: "بعيد" }).count(), 1);
    await A.screenshot({ path: `${SHOTS}/05-dashboard-away.png` });
    await B.mouse.move(300, 300);
    await B.mouse.move(320, 340);
    await expectStatus(A, "سارة الموظفة", "available", 10_000);
  });

  await check("فترات الحالة تتسجل في status_periods (متاح ← بعيد ← متاح)", async () => {
    await B.waitForTimeout(1000);
    const { rows } = await sql("select status from public.status_periods where session_id=$1 order by started_at", [sessionId]);
    const seq = rows.map((r) => r.status);
    assert.deepEqual(seq.slice(0, 3), ["available", "away", "available"], seq.join(","));
  });

  await check("تجميد التبويب (قفل الشاشة / نوم الجهاز): «بعيد» يتسجل بأثر رجعي عند الرجوع", async () => {
    await B.mouse.move(400, 420);
    await B.mouse.move(430, 450);
    await B.waitForTimeout(1500);
    const cdp = await B.context().newCDPSession(B);
    // نفس اللي يسويه Chrome للتبويبات بالخلفية: كل المؤقتات والكود يوقف
    await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
    const frozenAt = Date.now();
    await new Promise((r) => setTimeout(r, 40_000)); // مهلة الخمول في الاختبار 20 ثانية
    await cdp.send("Page.setWebLifecycleState", { state: "active" });
    await B.mouse.move(300, 300);
    await B.mouse.move(340, 360);
    await B.waitForTimeout(2500);
    const { rows } = await sql(
      `select extract(epoch from started_at) * 1000 s, extract(epoch from coalesce(ended_at, now()) - started_at) secs
         from public.status_periods where session_id=$1 and status='away' order by started_at desc limit 1`,
      [sessionId],
    );
    assert.ok(rows.length, "لازم تتسجل فترة بعيد");
    const secs = Number(rows[0].secs);
    // الغياب ~41.5 ثانية − 20 ثانية مهلة = ~21 ثانية بعيد
    assert.ok(secs >= 15 && secs <= 30, `مدة البعيد ${secs}`);
    // بدأت بعد آخر حركة بـ 20 ثانية تقريباً (مو لحظة الرجوع)
    const startDelta = (Number(rows[0].s) - (frozenAt - 1500)) / 1000;
    assert.ok(startDelta >= 17 && startDelta <= 24, `بداية البعيد بعد ${startDelta}ث من آخر حركة`);
    const { rows: open } = await sql(
      "select status from public.status_periods where session_id=$1 and ended_at is null",
      [sessionId],
    );
    assert.equal(open[0].status, "available");
  });

  await check("كشف الحركة على مستوى الجهاز: الشغل في برنامج ثاني يبقيه «متاح»، والخمول أو قفل الشاشة = «بعيد»", async () => {
    const pickerText = () => B.getByTestId("status-picker").first().textContent();
    // بدون إذن: الشريط يطلب التفعيل
    await B.getByTestId("system-idle-banner").waitFor();

    const bcdp = await browser.newBrowserCDPSession();
    const { targetInfo } = await (await B.context().newCDPSession(B)).send("Target.getTargetInfo");
    const browserContextId = targetInfo.browserContextId;
    await bcdp.send("Browser.grantPermissions", { permissions: ["idleDetection"], origin: BASE, browserContextId });
    await B.reload();
    await B.getByTestId("shift-timer").waitFor();
    assert.equal(await B.getByTestId("system-idle-banner").count(), 0);
    await B.getByTestId("status-picker").first().click();
    await B.getByTestId("system-idle-on").waitFor();
    await B.keyboard.press("Escape");

    const cdp = await B.context().newCDPSession(B);
    // المستخدم يشتغل في برنامج ثاني: ما فيه أي حدث داخل الصفحة لمدة أطول من مهلة الخمول (20ث)
    await cdp.send("Emulation.setIdleOverride", { isUserActive: true, isScreenUnlocked: true });
    await B.waitForTimeout(30_000);
    assert.match(await pickerText(), /متاح/, "لازم يبقى متاح لأنه نشط على الجهاز");

    // خامل على مستوى الجهاز
    await cdp.send("Emulation.setIdleOverride", { isUserActive: false, isScreenUnlocked: true });
    await B.getByTestId("status-picker").first().filter({ hasText: "بعيد" }).waitFor({ timeout: 10_000 });
    await B.waitForTimeout(1500);
    let { rows } = await sql("select status from public.status_periods where session_id=$1 and ended_at is null", [sessionId]);
    assert.equal(rows[0].status, "away");

    // رجع
    await cdp.send("Emulation.setIdleOverride", { isUserActive: true, isScreenUnlocked: true });
    await B.getByTestId("status-picker").first().filter({ hasText: "متاح" }).waitFor({ timeout: 10_000 });

    // قفل الشاشة = بعيد حتى لو فيه حركة مسجلة
    await cdp.send("Emulation.setIdleOverride", { isUserActive: true, isScreenUnlocked: false });
    await B.getByTestId("status-picker").first().filter({ hasText: "بعيد" }).waitFor({ timeout: 10_000 });
    await cdp.send("Emulation.setIdleOverride", { isUserActive: true, isScreenUnlocked: true });
    await B.getByTestId("status-picker").first().filter({ hasText: "متاح" }).waitFor({ timeout: 10_000 });
    await B.waitForTimeout(1500);
    ({ rows } = await sql("select status from public.status_periods where session_id=$1 and ended_at is null", [sessionId]));
    assert.equal(rows[0].status, "available");
    await cdp.send("Emulation.clearIdleOverride");
    await bcdp.send("Browser.resetPermissions", { browserContextId });
  });

  await check("إنهاء الدوام والساعات = الجلسة − بعيد", async () => {
    await B.getByTestId("end-shift").click();
    await B.getByTestId("confirm-end-shift").click();
    await B.getByTestId("start-shift").waitFor();
    const { rows } = await sql(
      `select s.ended_reason,
              extract(epoch from s.ended_at - s.started_at) gross,
              coalesce(sum(extract(epoch from p.ended_at - p.started_at)) filter (where p.status in ('away','brb')), 0) idle
         from public.work_sessions s join public.status_periods p on p.session_id = s.id
        where s.id = $1 group by s.id`,
      [sessionId],
    );
    assert.equal(rows[0].ended_reason, "manual");
    assert.ok(Number(rows[0].idle) >= 2, "لازم يكون فيه وقت بعيد مسجل");
    assert.ok(Number(rows[0].gross) > Number(rows[0].idle));
    await B.goto(`${BASE}/me/hours`);
    await B.getByTestId("session-row").first().waitFor();
    await B.screenshot({ path: `${SHOTS}/06-my-hours.png`, fullPage: true });
  });

  await check("إغلاق التبويب = «غير متصل» عند الزميل", async () => {
    await A.goto(`${BASE}/dashboard`);
    await expectStatus(A, "سارة الموظفة", "available");
    await B.close();
    await expectStatus(A, "سارة الموظفة", "offline", 30_000);
    B = await ctxB.newPage();
    await B.goto(`${BASE}/dashboard`);
    await expectStatus(A, "سارة الموظفة", "available");
  });

  let autoId;
  await check("الإغلاق التلقائي: انقطاع heartbeat > 15 دقيقة ثم Cron", async () => {
    await B.getByTestId("start-shift").click();
    await B.getByTestId("shift-timer").waitFor();
    await B.close(); // انقطاع
    const { rows } = await sql("select id from public.work_sessions where ended_at is null");
    autoId = rows[0].id;
    // نحاكي مرور 20 دقيقة بدون نبضات
    await sql(
      `update public.work_sessions set started_at = now() - interval '2 hours', last_heartbeat = now() - interval '20 minutes' where id=$1`,
      [autoId],
    );
    await sql(`update public.status_periods set started_at = now() - interval '2 hours' where session_id=$1`, [autoId]);
    // بدون سر = مرفوض
    assert.equal((await fetch(`${BASE}/api/cron/close-sessions`)).status, 401);
    const res = await fetch(`${BASE}/api/cron/close-sessions`, { headers: { authorization: `Bearer ${CRON_SECRET}` } });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).closed, 1);
    const { rows: r2 } = await sql(
      "select ended_reason, ended_at = last_heartbeat at_hb from public.work_sessions where id=$1",
      [autoId],
    );
    assert.deepEqual(r2[0], { ended_reason: "auto_closed", at_hb: true });
  });

  await check("الموظف يرجع: المتصفح يعرف إن الجلسة انقفلت", async () => {
    B = await ctxB.newPage();
    await B.goto(`${BASE}/dashboard`);
    await B.getByTestId("start-shift").waitFor();
  });

  await check("تقارير الأدمن: الإجماليات والرسم والجلسات", async () => {
    await A.goto(`${BASE}/admin/reports`);
    await A.getByTestId("daily-chart").locator(".recharts-bar-rectangle").first().waitFor({ timeout: 10_000 });
    await A.locator('[data-testid="session-row"]', { hasText: "إغلاق تلقائي" }).waitFor();
    const net = await A.getByTestId("report-net").textContent();
    assert.match(net, /1س 4\d?د|1س 5\dد|2س/); // ~1س 40د صافي (ساعتين ناقص 20 دقيقة بعد آخر نبضة) + الجلسة القصيرة
    await A.screenshot({ path: `${SHOTS}/07-reports.png`, fullPage: true });
  });

  await check("الأدمن يعدّل جلسة (نسيان إنهاء الدوام) ويتسجل مين ومتى", async () => {
    const row = A.locator(`[data-testid="session-row"][data-session-id="${autoId}"]`);
    await row.getByTestId("edit-session").click();
    const endInput = A.getByTestId("edit-session-end");
    const v = await endInput.inputValue(); // YYYY-MM-DDTHH:mm
    const [d, hm] = v.split("T");
    const [h, m] = hm.split(":").map(Number);
    const newMin = h * 60 + m + 10;
    await endInput.fill(`${d}T${String(Math.floor(newMin / 60) % 24).padStart(2, "0")}:${String(newMin % 60).padStart(2, "0")}`);
    await A.getByTestId("edit-session-save").click();
    await A.locator(`[data-testid="session-row"][data-session-id="${autoId}"]`, { hasText: "تعديل المدير" }).waitFor();
    const { rows } = await sql(
      "select s.ended_reason, p.full_name editor, s.edited_at is not null edited from public.work_sessions s join public.profiles p on p.id = s.edited_by where s.id=$1",
      [autoId],
    );
    assert.deepEqual(rows[0], { ended_reason: "admin_edit", editor: "نورة المديرة", edited: true });
  });

  await check("تصدير CSV (للأدمن فقط)", async () => {
    const res = await A.request.get(`${BASE}/admin/reports/export`);
    assert.equal(res.status(), 200);
    assert.match(res.headers()["content-type"], /text\/csv/);
    const body = await res.text();
    assert.ok(body.startsWith("﻿"));
    assert.match(body, /سارة الموظفة/);
    assert.match(body, /تعديل المدير/);
    fs.writeFileSync(`${SHOTS}/report.csv`, body);
  });

  await check("نسيت كلمة المرور: الإيميل ← الرابط ← كلمة جديدة ← دخول", async () => {
    const ctxC = await browser.newContext({ locale: "ar-SA" });
    const C = await ctxC.newPage();
    await C.goto(`${BASE}/forgot-password`);
    await C.fill("#email", "sara@test.local");
    await C.click('button[type="submit"]');
    await C.getByText("إذا كان الإيميل مسجّل").waitFor();
    const link = await latestMailLink("sara@test.local", /reset/i);
    await C.goto(link);
    await C.waitForURL(/\/reset-password/, { timeout: 15_000 });
    await C.fill("#password", "NewPassw0rd!9");
    await C.fill("#confirm", "NewPassw0rd!9");
    await C.click('button[type="submit"]');
    await C.waitForURL(/\/dashboard/);
    await ctxC.close();
    const ctxD = await browser.newContext();
    const D = await ctxD.newPage();
    await login(D, "sara@test.local", "NewPassw0rd!9");
    await D.waitForURL(/\/dashboard/);
    await ctxD.close();
  });

  await check("دعوة مستخدم بالإيميل: الرابط ← تعيين كلمة المرور ← الحساب نشط مباشرة", async () => {
    await A.goto(`${BASE}/admin/users`);
    await A.getByTestId("invite-open").click();
    await A.fill("#invite-name", "فهد المدعو");
    await A.fill("#invite-email", "fahad@test.local");
    await A.getByTestId("invite-submit").click();
    await A.locator('[data-testid="user-row"][data-email="fahad@test.local"][data-status="active"]').waitFor();
    const link = await latestMailLink("fahad@test.local", /invite/i);
    const ctxF = await browser.newContext({ locale: "ar-SA" });
    const F = await ctxF.newPage();
    await F.goto(link);
    await F.waitForURL(/\/reset-password/, { timeout: 15_000 });
    await F.fill("#password", PASSWORD);
    await F.fill("#confirm", PASSWORD);
    await F.click('button[type="submit"]');
    await F.waitForURL(/\/dashboard/);
    await A.goto(`${BASE}/dashboard`);
    await expectStatus(A, "فهد المدعو", "available");
    await ctxF.close();
  });

  await check("تعديل الاسم والدور من الأدمن", async () => {
    await A.goto(`${BASE}/admin/users`);
    const row = A.locator('[data-testid="user-row"][data-email="fahad@test.local"]');
    await row.getByTestId("user-actions").click();
    await A.getByTestId("edit-user").click();
    await A.fill("#edit-name", "فهد العتيبي");
    await A.getByTestId("edit-role").click();
    await A.getByRole("option", { name: "مدير" }).click();
    await A.getByTestId("edit-user-save").click();
    await A.locator('[data-testid="user-row"][data-email="fahad@test.local"]', { hasText: "فهد العتيبي" }).waitFor();
    const { rows } = await sql("select full_name, role from public.profiles where email='fahad@test.local'");
    assert.deepEqual(rows[0], { full_name: "فهد العتيبي", role: "admin" });
  });

  await check("تعطيل الحساب يطرده ويمنع دخوله، وإعادة التفعيل ترجّعه", async () => {
    await A.goto(`${BASE}/admin/users`);
    const row = () => A.locator('[data-testid="user-row"][data-email="sara@test.local"]');
    await row().getByTestId("user-actions").click();
    await A.getByTestId("disable-user").click();
    await A.locator('[data-testid="user-row"][data-email="sara@test.local"][data-status="disabled"]').waitFor();
    await B.goto(`${BASE}/dashboard`);
    await B.waitForURL(/\/(disabled|login)/);
    const ctxE = await browser.newContext();
    const E = await ctxE.newPage();
    await login(E, "sara@test.local", "NewPassw0rd!9");
    await E.getByRole("alert").filter({ hasText: "معطّل" }).waitFor();
    await row().getByTestId("user-actions").click();
    await A.getByTestId("enable-user").click();
    await A.locator('[data-testid="user-row"][data-email="sara@test.local"][data-status="active"]').waitFor();
    await login(E, "sara@test.local", "NewPassw0rd!9");
    await E.waitForURL(/\/dashboard/);
    await ctxE.close();
  });

  await check("حذف مستخدم مع رسالة تأكيد", async () => {
    await A.goto(`${BASE}/admin/users`);
    await A.locator('[data-testid="user-row"][data-email="fahad@test.local"]').getByTestId("user-actions").click();
    await A.getByTestId("delete-user").click();
    await A.getByText("هذا الإجراء ما يمكن التراجع عنه").waitFor();
    await A.getByTestId("confirm-delete").click();
    await A.locator('[data-testid="user-row"][data-email="fahad@test.local"]').waitFor({ state: "detached" });
    const { rows } = await sql("select count(*)::int n from auth.users where email='fahad@test.local'");
    assert.equal(rows[0].n, 0);
  });

  await check("صفحة «وش اللي نتابعه» متاحة بدون تسجيل دخول", async () => {
    const ctxP = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const P = await ctxP.newPage();
    await P.goto(`${BASE}/privacy`);
    await P.getByRole("heading", { name: "وش اللي نتابعه عنك؟" }).waitFor();
    await P.screenshot({ path: `${SHOTS}/08-privacy-mobile.png`, fullPage: true });
    await ctxP.close();
  });

  await check("تسجيل الخروج", async () => {
    await A.goto(`${BASE}/dashboard`);
    await A.getByTestId("user-menu").click();
    await A.getByTestId("sign-out").click();
    await A.waitForURL(/\/login/);
    await A.goto(`${BASE}/dashboard`);
    await A.waitForURL(/\/login/);
  });
} finally {
  await browser.close();
  await db.end();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} ناجح`);
  if (failed) process.exitCode = 1;
}
