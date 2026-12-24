#!/usr/bin/env bash
# يولّد db/setup.sql (تثبيت جديد) و db/reset-demo.sql (مسح + تثبيت + بيانات تجريبية) من db/migrations
set -euo pipefail
cd "$(dirname "$0")/.."
{
  echo "-- ملف واحد للصق في SQL Editor (Supabase أو أي PostgreSQL) — ناتج دمج db/migrations بالترتيب."
  echo "-- بعده: alter role pe_app with login password '...';  ثم (اختياري للتجربة) محتوى db/seed.sql"
  echo "-- لقاعدة فيها بيانات حقيقية من نسخة سابقة: شغّل فقط ملفات db/migrations الجديدة غير المطبقة."
  for f in db/migrations/*.sql; do echo; echo "-- ===== $f ====="; cat "$f"; done
} > db/setup.sql
{
  echo "-- ⚠ للتجربة فقط: يحذف كل بيانات النظام (المخطط pe) ثم يعيد التثبيت مع البيانات التجريبية."
  echo "-- الدور pe_app وكلمة مروره تبقى كما هي، فلا حاجة لتعديل DATABASE_URL."
  echo "drop schema if exists pe cascade;"
  echo
  cat db/setup.sql
  echo
  echo "-- ===== db/seed.sql ====="
  cat db/seed.sql
} > db/reset-demo.sql
echo "✓ db/setup.sql + db/reset-demo.sql"
