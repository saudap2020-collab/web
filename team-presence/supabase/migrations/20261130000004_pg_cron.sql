-- =====================================================================
-- pg_cron: إغلاق الجلسات المنقطعة تلقائياً كل 5 دقائق
-- (إذا ما تبي pg_cron استخدم Vercel Cron بدلاً منه: /api/cron/close-sessions)
-- =====================================================================

create extension if not exists pg_cron with schema pg_catalog;

grant usage on schema cron to postgres;

-- cron.schedule باسم مهمة يحدّث المهمة إذا كانت موجودة
select cron.schedule(
  'close-stale-work-sessions',
  '*/5 * * * *',
  $$ select public.close_stale_sessions(); $$
);
