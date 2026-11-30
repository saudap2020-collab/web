-- =====================================================================
-- صلاحيات صريحة للأدوار (مشاريع Supabase الجديدة ما تعطيها تلقائياً)
-- بدونها ترجع الطلبات 403 حتى مع سياسات RLS صحيحة.
-- RLS يبقى هو اللي يحدد أي صفوف يشوفها كل مستخدم.
-- =====================================================================

grant usage on schema public to anon, authenticated, service_role;

-- المستخدمون المسجّلون (RLS يقيّد الصفوف)
grant select, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.work_sessions to authenticated;
grant select, insert, update, delete on public.status_periods to authenticated;
grant select on public.session_edit_log to authenticated;
grant select on public.team_directory to authenticated;

-- service_role (Server Actions و Vercel Cron) يتجاوز RLS ويحتاج صلاحيات كاملة
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- الدوال المستخدمة داخل سياسات RLS والـ view
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_active_user() to authenticated;
grant execute on function public._require_active_user() to authenticated;
grant execute on function public.session_timeout() to authenticated;

-- دوال الجلسات (مكررة للتأكيد)
grant execute on function public.start_work_session(public.presence_status) to authenticated;
grant execute on function public.end_work_session() to authenticated;
grant execute on function public.heartbeat() to authenticated;
grant execute on function public.set_session_status(public.presence_status) to authenticated;
grant execute on function public.admin_edit_session(uuid, timestamptz, timestamptz, text) to authenticated;

-- الأنواع (enums)
grant usage on type public.user_role, public.account_status, public.presence_status, public.session_end_reason
  to authenticated, service_role;
