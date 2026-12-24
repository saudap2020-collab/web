// تشغيل الـ migrations (وبشكل اختياري البيانات التجريبية) على قاعدة البيانات.
// الاستخدام:
//   ADMIN_DATABASE_URL=postgres://... PE_APP_PASSWORD=... node scripts/db-setup.mjs [--seed] [--reset]
// ADMIN_DATABASE_URL: اتصال بصلاحية المالك (مثلاً postgres في Supabase) — للإعداد فقط.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const url = process.env.ADMIN_DATABASE_URL;
if (!url) {
  console.error("ضع ADMIN_DATABASE_URL (اتصال المالك) في متغيرات البيئة");
  process.exit(1);
}
const args = new Set(process.argv.slice(2));
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  if (args.has("--reset")) {
    console.log("• حذف المخطط pe بالكامل…");
    await client.query("drop schema if exists pe cascade");
  }
  const dir = path.join(root, "db", "migrations");
  // تتبّع الـ migrations المطبّقة حتى لا يُعاد تشغيلها
  const has = async (rel) => (await client.query("select to_regclass($1) r", [rel])).rows[0].r !== null;
  const applied = new Set();
  if (await has("pe.schema_migrations")) {
    for (const r of (await client.query("select name from pe.schema_migrations")).rows) applied.add(r.name);
  } else if (await has("pe.users")) {
    applied.add("001_schema.sql").add("002_security.sql"); // قاعدة قديمة قبل جدول التتبّع
  }
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    if (applied.has(f)) { console.log("• (مطبّق مسبقاً)", f); continue; }
    console.log("• migration:", f);
    await client.query(readFileSync(path.join(dir, f), "utf8"));
    if (await has("pe.schema_migrations")) await client.query("insert into pe.schema_migrations (name) values ($1) on conflict do nothing", [f]);
  }
  if (process.env.PE_APP_PASSWORD) {
    console.log("• تفعيل دخول الدور pe_app");
    const pw = process.env.PE_APP_PASSWORD.replace(/'/g, "''");
    await client.query(`alter role pe_app with login password '${pw}'`);
  }
  if (args.has("--seed")) {
    console.log("• البيانات التجريبية");
    await client.query(readFileSync(path.join(root, "db", "seed.sql"), "utf8"));
  }
  console.log("✓ تم");
} finally {
  await client.end();
}
