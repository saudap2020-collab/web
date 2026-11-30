-- =====================================================================
-- Row Level Security
--  * الموظف يشوف بياناته فقط، ويعدّل ملفه (الاسم والصورة) فقط
--  * جلسات العمل يكتبها الموظف عبر دوال RPC بوقت السيرفر (انظر الملف السابق)
--  * الأدمن يشوف ويعدّل الكل
--  * الأسماء والصور متاحة لكل مستخدم نشط عبر view: team_directory
-- =====================================================================

alter table public.profiles enable row level security;
alter table public.work_sessions enable row level security;
alter table public.status_periods enable row level security;
alter table public.session_edit_log enable row level security;

-- anon ما له أي وصول مباشر للجداول
revoke all on public.profiles, public.work_sessions, public.status_periods, public.session_edit_log from anon;

-- ---------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------
create policy "profiles: read own or admin"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_admin());

-- التعديل الذاتي: الأعمدة الحساسة محمية بالـ trigger profiles_guard
create policy "profiles: update own"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "profiles: admin update"
  on public.profiles for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "profiles: admin delete"
  on public.profiles for delete to authenticated
  using (public.is_admin());

-- لا توجد سياسة insert: الإنشاء يتم فقط عبر trigger handle_new_user

-- ---------------------------------------------------------------------
-- work_sessions
-- ---------------------------------------------------------------------
create policy "work_sessions: read own or admin"
  on public.work_sessions for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

create policy "work_sessions: admin insert"
  on public.work_sessions for insert to authenticated
  with check (public.is_admin());

create policy "work_sessions: admin update"
  on public.work_sessions for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "work_sessions: admin delete"
  on public.work_sessions for delete to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- status_periods
-- ---------------------------------------------------------------------
create policy "status_periods: read own or admin"
  on public.status_periods for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());

create policy "status_periods: admin insert"
  on public.status_periods for insert to authenticated
  with check (public.is_admin());

create policy "status_periods: admin update"
  on public.status_periods for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "status_periods: admin delete"
  on public.status_periods for delete to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- session_edit_log: قراءة للأدمن وصاحب الجلسة. الكتابة عبر admin_edit_session فقط
-- ---------------------------------------------------------------------
create policy "session_edit_log: read admin or owner"
  on public.session_edit_log for select to authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.work_sessions s
      where s.id = session_id and s.user_id = (select auth.uid())
    )
  );

-- =====================================================================
-- Realtime: قناة الحضور الخاصة "office" للمستخدمين النشطين فقط
-- (يتطلب الاشتراك بالقناة مع config.private = true)
-- =====================================================================
create policy "office presence: active users can listen"
  on realtime.messages for select to authenticated
  using (
    (select realtime.topic()) = 'office'
    and realtime.messages.extension in ('presence')
    and public.is_active_user()
  );

create policy "office presence: active users can track"
  on realtime.messages for insert to authenticated
  with check (
    (select realtime.topic()) = 'office'
    and realtime.messages.extension in ('presence')
    and public.is_active_user()
  );
