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
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    console.log("• migration:", f);
    await client.query(readFileSync(path.join(dir, f), "utf8"));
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
