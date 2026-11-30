-- ============================================================
-- حاضر: إعداد قاعدة البيانات كاملة (كل الملفات مجمّعة بالترتيب)
-- الصقه كاملاً في Supabase ← SQL Editor ← New query ← Run
-- ============================================================

-- >>> 20261130000001_schema.sql
-- =====================================================================
-- المخطط الأساسي: الأنواع والجداول والفهارس
-- =====================================================================

create type public.user_role as enum ('admin', 'employee');
create type public.account_status as enum ('pending', 'active', 'disabled');

-- حالات الحضور المسجّلة داخل جلسة العمل
--   available  = متاح
--   in_meeting = في اجتماع
--   dnd        = لا تزعج
--   brb        = برجع بعد شوي (يُحسب كـ "بعيد" في الساعات)
--   away       = بعيد (خمول تلقائي)
--   offline    = غير متصل (لا يُسجَّل داخل الجلسات، موجود للاكتمال)
create type public.presence_status as enum ('available', 'in_meeting', 'dnd', 'brb', 'away', 'offline');

create type public.session_end_reason as enum ('manual', 'auto_closed', 'admin_edit');

-- ---------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  full_name     text not null default '' check (char_length(full_name) <= 120),
  email         text,
  role          public.user_role not null default 'employee',
  status        public.account_status not null default 'pending',
  avatar_url    text check (avatar_url is null or char_length(avatar_url) <= 1000),
  last_seen_at  timestamptz,
  created_at    timestamptz not null default now()
);

comment on column public.profiles.email is 'نسخة من إيميل auth.users لعرضها للأدمن فقط (محمية بـ RLS)';
comment on column public.profiles.last_seen_at is 'آخر نبضة من المتصفح، تُستخدم لعرض "آخر ظهور"';

create index profiles_status_idx on public.profiles (status);

-- ---------------------------------------------------------------------
-- work_sessions
-- ---------------------------------------------------------------------
create table public.work_sessions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  started_at      timestamptz not null default now(),
  ended_at        timestamptz,
  last_heartbeat  timestamptz not null default now(),
  ended_reason    public.session_end_reason,
  edited_by       uuid references public.profiles (id) on delete set null,
  edited_at       timestamptz,
  created_at      timestamptz not null default now(),
  constraint work_sessions_time_order check (ended_at is null or ended_at >= started_at)
);

create index work_sessions_user_id_idx on public.work_sessions (user_id);
create index work_sessions_started_at_idx on public.work_sessions (started_at);
create index work_sessions_user_started_idx on public.work_sessions (user_id, started_at desc);
-- جلسة مفتوحة واحدة فقط لكل موظف
create unique index work_sessions_one_open_per_user on public.work_sessions (user_id) where ended_at is null;
-- يسرّع بحث الإغلاق التلقائي
create index work_sessions_open_heartbeat_idx on public.work_sessions (last_heartbeat) where ended_at is null;

-- ---------------------------------------------------------------------
-- status_periods
-- ---------------------------------------------------------------------
create table public.status_periods (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.work_sessions (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  status      public.presence_status not null,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz,
  constraint status_periods_time_order check (ended_at is null or ended_at >= started_at)
);

create index status_periods_session_id_idx on public.status_periods (session_id);
create index status_periods_user_id_idx on public.status_periods (user_id);
create index status_periods_started_at_idx on public.status_periods (started_at);
create unique index status_periods_one_open_per_session on public.status_periods (session_id) where ended_at is null;

-- >>> 20261130000002_functions_and_triggers.sql
-- =====================================================================
-- دوال مساعدة، Triggers، ودوال RPC لجلسات العمل
-- =====================================================================

-- مدة انقطاع الـ heartbeat التي تُغلق بعدها الجلسة تلقائياً
create or replace function public.session_timeout()
returns interval
language sql
immutable
as $$ select interval '15 minutes' $$;

-- ---------------------------------------------------------------------
-- دوال التحقق من الصلاحيات (security definer لتفادي التكرار اللانهائي في RLS)
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin' and status = 'active'
  );
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and status = 'active'
  );
$$;

-- ---------------------------------------------------------------------
-- إنشاء profile تلقائياً عند تسجيل أي مستخدم. أول مستخدم = admin نشط.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_first boolean;
  v_name text;
begin
  -- قفل لمنع تسجيل مستخدمَين "أوائل" في نفس اللحظة
  perform pg_advisory_xact_lock(hashtext('public.handle_new_user'));

  select not exists (select 1 from public.profiles) into v_is_first;

  v_name := left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1), ''), 120);

  insert into public.profiles (id, full_name, email, role, status)
  values (
    new.id,
    v_name,
    new.email,
    case when v_is_first then 'admin'::public.user_role else 'employee'::public.user_role end,
    case when v_is_first then 'active'::public.account_status else 'pending'::public.account_status end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- مزامنة الإيميل إذا تغيّر في auth.users
create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- ---------------------------------------------------------------------
-- حماية الأعمدة الحساسة في profiles:
--  * غير الأدمن لا يقدر يغيّر الدور أو الحالة أو الإيميل
--  * لا يمكن إزالة آخر أدمن نشط
-- ---------------------------------------------------------------------
create or replace function public.profiles_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    -- الطلبات القادمة من مستخدم عادي (وليس service_role أو postgres)
    if (select auth.uid()) is not null and not public.is_admin() then
      if new.role is distinct from old.role
         or new.status is distinct from old.status
         or new.email is distinct from old.email
         or new.id is distinct from old.id
         or new.created_at is distinct from old.created_at then
        raise exception 'غير مسموح بتعديل هذه الحقول' using errcode = '42501';
      end if;
    end if;

    if old.role = 'admin' and old.status = 'active'
       and (new.role <> 'admin' or new.status <> 'active')
       and not exists (
         select 1 from public.profiles
         where role = 'admin' and status = 'active' and id <> old.id
       ) then
      raise exception 'لا يمكن إزالة آخر مدير نشط في النظام' using errcode = 'P0001';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    -- يطبّق على طلبات المستخدمين عبر الـ API (الصيانة المباشرة من postgres مستثناة)
    if (select auth.uid()) is not null
       and old.role = 'admin' and old.status = 'active'
       and not exists (
         select 1 from public.profiles
         where role = 'admin' and status = 'active' and id <> old.id
       ) then
      raise exception 'لا يمكن حذف آخر مدير نشط في النظام' using errcode = 'P0001';
    end if;
    return old;
  end if;

  return null;
end;
$$;

create trigger profiles_guard_update
  before update on public.profiles
  for each row execute function public.profiles_guard();

create trigger profiles_guard_delete
  before delete on public.profiles
  for each row execute function public.profiles_guard();

-- ---------------------------------------------------------------------
-- دليل الفريق: الأسماء والصور فقط، متاح لكل مستخدم نشط
-- (view بصلاحيات المالك، فلا يكشف الإيميل أو الحالة لغير الأدمن)
-- ---------------------------------------------------------------------
create view public.team_directory
with (security_invoker = false)
as
  select p.id, p.full_name, p.avatar_url, p.role, p.last_seen_at
  from public.profiles p
  where p.status = 'active'
    and public.is_active_user();

revoke all on public.team_directory from anon, public;
grant select on public.team_directory to authenticated;

-- =====================================================================
-- جلسات العمل
-- كل الكتابة من الموظف تمر عبر هذه الدوال، وتستخدم وقت السيرفر now()
-- حتى لا يقدر أحد يزوّر أوقات البداية أو النهاية من المتصفح.
-- =====================================================================

-- إغلاق الجلسات التي انقطع الـ heartbeat فيها أكثر من 15 دقيقة.
-- تُغلق عند آخر heartbeat ويُسجَّل السبب auto_closed.
create or replace function public.close_stale_sessions(p_user_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with closed as (
    update public.work_sessions s
       set ended_at = greatest(s.last_heartbeat, s.started_at),
           ended_reason = 'auto_closed'
     where s.ended_at is null
       and s.last_heartbeat < now() - public.session_timeout()
       and (p_user_id is null or s.user_id = p_user_id)
    returning s.id, s.ended_at
  ),
  trimmed as (
    update public.status_periods sp
       set ended_at = greatest(sp.started_at, c.ended_at)
      from closed c
     where sp.session_id = c.id
       and sp.ended_at is null
    returning sp.id
  )
  select count(*) into v_count from closed;

  return v_count;
end;
$$;

-- لا يستدعيها مباشرة إلا service_role (Vercel Cron) و pg_cron
revoke execute on function public.close_stale_sessions(uuid) from public, anon, authenticated;
grant execute on function public.close_stale_sessions(uuid) to service_role;

create or replace function public._require_active_user()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'الحساب غير مفعّل' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

revoke execute on function public._require_active_user() from public, anon;

-- بدء الدوام (إذا فيه جلسة مفتوحة ترجع نفسها)
create or replace function public.start_work_session(p_status public.presence_status default 'available')
returns public.work_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public._require_active_user();
  v_session public.work_sessions;
begin
  perform public.close_stale_sessions(v_uid);

  select * into v_session from public.work_sessions
   where user_id = v_uid and ended_at is null;
  if found then
    return v_session;
  end if;

  insert into public.work_sessions (user_id, started_at, last_heartbeat)
  values (v_uid, now(), now())
  returning * into v_session;

  insert into public.status_periods (session_id, user_id, status, started_at)
  values (v_session.id, v_uid,
          case when p_status = 'offline' then 'available'::public.presence_status else p_status end,
          now());

  update public.profiles set last_seen_at = now() where id = v_uid;
  return v_session;
end;
$$;

-- إنهاء الدوام
create or replace function public.end_work_session()
returns public.work_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public._require_active_user();
  v_session public.work_sessions;
begin
  -- إذا الجلسة أصلاً منقطعة أكثر من 15 دقيقة تُغلق كـ auto_closed
  perform public.close_stale_sessions(v_uid);

  update public.work_sessions
     set ended_at = now(), ended_reason = 'manual', last_heartbeat = now()
   where user_id = v_uid and ended_at is null
  returning * into v_session;

  if v_session.id is not null then
    update public.status_periods
       set ended_at = now()
     where session_id = v_session.id and ended_at is null;
  end if;

  return v_session;
end;
$$;

-- نبضة كل 60 ثانية: تحدّث آخر ظهور، و last_heartbeat للجلسة المفتوحة.
-- ترجع الجلسة المفتوحة أو null (مثلاً إذا انقفلت تلقائياً).
create or replace function public.heartbeat()
returns public.work_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public._require_active_user();
  v_session public.work_sessions;
begin
  update public.profiles set last_seen_at = now() where id = v_uid;

  -- لو رجع المتصفح بعد انقطاع طويل، الجلسة تنقفل عند آخر heartbeat ولا "تنحيا"
  perform public.close_stale_sessions(v_uid);

  update public.work_sessions
     set last_heartbeat = now()
   where user_id = v_uid and ended_at is null
  returning * into v_session;

  return v_session;
end;
$$;

-- تسجيل تغيّر الحالة داخل الجلسة المفتوحة (لا يفعل شيئاً إذا الحالة نفسها)
create or replace function public.set_session_status(p_status public.presence_status)
returns public.work_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public._require_active_user();
  v_session public.work_sessions;
  v_period public.status_periods;
begin
  if p_status = 'offline' then
    raise exception 'حالة غير صالحة داخل الجلسة' using errcode = '22023';
  end if;

  perform public.close_stale_sessions(v_uid);

  update public.work_sessions
     set last_heartbeat = now()
   where user_id = v_uid and ended_at is null
  returning * into v_session;

  if v_session.id is null then
    return null;
  end if;

  select * into v_period from public.status_periods
   where session_id = v_session.id and ended_at is null
   for update;

  if found and v_period.status = p_status then
    return v_session;
  end if;

  if found then
    update public.status_periods set ended_at = now() where id = v_period.id;
  end if;

  insert into public.status_periods (session_id, user_id, status, started_at)
  values (v_session.id, v_uid, p_status, now());

  return v_session;
end;
$$;

-- ---------------------------------------------------------------------
-- تعديل الجلسة من الأدمن (مثلاً موظف نسي ينهي الدوام)
-- ---------------------------------------------------------------------
create table public.session_edit_log (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references public.work_sessions (id) on delete cascade,
  edited_by        uuid references public.profiles (id) on delete set null,
  edited_at        timestamptz not null default now(),
  old_started_at   timestamptz,
  old_ended_at     timestamptz,
  new_started_at   timestamptz,
  new_ended_at     timestamptz,
  note             text check (note is null or char_length(note) <= 500)
);

create index session_edit_log_session_idx on public.session_edit_log (session_id);

create or replace function public.admin_edit_session(
  p_session_id uuid,
  p_started_at timestamptz,
  p_ended_at timestamptz,
  p_note text default null
)
returns public.work_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := (select auth.uid());
  v_old public.work_sessions;
  v_new public.work_sessions;
begin
  if v_admin is null or not public.is_admin() then
    raise exception 'هذه العملية للمدير فقط' using errcode = '42501';
  end if;

  select * into v_old from public.work_sessions where id = p_session_id for update;
  if not found then
    raise exception 'الجلسة غير موجودة' using errcode = 'P0002';
  end if;

  if p_started_at is null then
    raise exception 'وقت البداية مطلوب' using errcode = '22023';
  end if;
  if p_started_at > now() then
    raise exception 'وقت البداية في المستقبل' using errcode = '22023';
  end if;
  if p_ended_at is null and v_old.ended_at is not null then
    raise exception 'وقت النهاية مطلوب للجلسات المغلقة' using errcode = '22023';
  end if;
  if p_ended_at is not null and p_ended_at < p_started_at then
    raise exception 'وقت النهاية قبل وقت البداية' using errcode = '22023';
  end if;
  if p_ended_at is not null and p_ended_at > now() then
    raise exception 'وقت النهاية في المستقبل' using errcode = '22023';
  end if;

  update public.work_sessions
     set started_at   = p_started_at,
         ended_at     = p_ended_at,
         ended_reason = case when p_ended_at is null then null else 'admin_edit'::public.session_end_reason end,
         last_heartbeat = case when p_ended_at is null then greatest(last_heartbeat, p_started_at) else p_ended_at end,
         edited_by    = v_admin,
         edited_at    = now()
   where id = p_session_id
  returning * into v_new;

  -- قصّ فترات الحالة على حدود الجلسة الجديدة
  delete from public.status_periods
   where session_id = p_session_id
     and (started_at >= coalesce(p_ended_at, 'infinity'::timestamptz)
          or coalesce(ended_at, 'infinity'::timestamptz) <= p_started_at);

  update public.status_periods
     set started_at = greatest(started_at, p_started_at),
         ended_at = case
                      when p_ended_at is null then ended_at
                      else least(coalesce(ended_at, p_ended_at), p_ended_at)
                    end
   where session_id = p_session_id;

  insert into public.session_edit_log
    (session_id, edited_by, old_started_at, old_ended_at, new_started_at, new_ended_at, note)
  values
    (p_session_id, v_admin, v_old.started_at, v_old.ended_at, p_started_at, p_ended_at, nullif(trim(p_note), ''));

  return v_new;
end;
$$;

-- صلاحيات التنفيذ: المستخدمون المسجّلون فقط
revoke execute on function public.start_work_session(public.presence_status) from public, anon;
revoke execute on function public.end_work_session() from public, anon;
revoke execute on function public.heartbeat() from public, anon;
revoke execute on function public.set_session_status(public.presence_status) from public, anon;
revoke execute on function public.admin_edit_session(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.start_work_session(public.presence_status) to authenticated;
grant execute on function public.end_work_session() to authenticated;
grant execute on function public.heartbeat() to authenticated;
grant execute on function public.set_session_status(public.presence_status) to authenticated;
grant execute on function public.admin_edit_session(uuid, timestamptz, timestamptz, text) to authenticated;

-- >>> 20261130000003_rls.sql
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

-- >>> 20261130000004_pg_cron.sql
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

-- >>> 20261201000005_grants.sql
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

-- >>> 20261201000006_record_idle_gap.sql
-- =====================================================================
-- تسجيل فترة خمول بأثر رجعي
-- لما ينام الجهاز أو يقفل الشاشة أو يجمّد المتصفح التبويب، يتوقف كود كشف الخمول.
-- أول ما يرجع الموظف، المتصفح يحسب متى بدأ الخمول فعلاً (آخر نشاط + 5 دقائق)
-- ويرسل الفترة هنا لتُسجَّل "بعيد".
--
-- آمنة: تسجيل وقت "بعيد" يُنقص الساعات فقط، والأوقات مقيّدة داخل الجلسة المفتوحة
-- وما تتجاوز وقت السيرفر الحالي.
--   p_since: بداية الخمول
--   p_until: نهاية الخمول (null = ما زال خاملاً، تبقى فترة "بعيد" مفتوحة)
-- =====================================================================

create or replace function public.record_idle_gap(p_since timestamptz, p_until timestamptz default null)
returns public.work_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public._require_active_user();
  v_session public.work_sessions;
  v_open public.status_periods;
  v_since timestamptz;
  v_until timestamptz;
  v_resume public.presence_status;
begin
  perform public.close_stale_sessions(v_uid);

  select * into v_session from public.work_sessions
   where user_id = v_uid and ended_at is null
   for update;
  if not found then
    return null;
  end if;

  v_since := least(greatest(p_since, v_session.started_at), now());
  v_until := case when p_until is null then null else least(greatest(p_until, v_since), now()) end;
  if v_until is not null and v_until - v_since < interval '1 second' then
    return v_session;
  end if;

  select * into v_open from public.status_periods
   where session_id = v_session.id and ended_at is null;

  -- "في اجتماع" و"لا تزعج" تغلب الخمول (أولوية الحالات)
  if found and v_open.status in ('dnd', 'in_meeting') then
    return v_session;
  end if;

  -- الحالة اللي نرجع لها بعد فترة الخمول
  v_resume := case
    when not found or v_open.status = 'away' then 'available'::public.presence_status
    else v_open.status
  end;

  -- 1) الفترات اللي تبدأ داخل مدى الخمول: تنحذف (أو تُقص إذا تعدّت نهايته)
  delete from public.status_periods
   where session_id = v_session.id
     and started_at >= v_since
     and (v_until is null or coalesce(ended_at, 'infinity'::timestamptz) <= v_until);

  if v_until is not null then
    update public.status_periods
       set started_at = v_until
     where session_id = v_session.id
       and started_at >= v_since and started_at < v_until;
  end if;

  -- 2) الفترة اللي تغطي بداية الخمول: تنقفل عند بدايته
  --    (وإذا كانت مفتوحة أو تمتد بعد نهايته، نكمّلها بعد الخمول)
  if v_until is not null and exists (
       select 1 from public.status_periods
        where session_id = v_session.id and started_at < v_since
          and coalesce(ended_at, 'infinity'::timestamptz) > v_until) then
    select status into v_resume from public.status_periods
     where session_id = v_session.id and started_at < v_since
       and coalesce(ended_at, 'infinity'::timestamptz) > v_until
     limit 1;
    insert into public.status_periods (session_id, user_id, status, started_at, ended_at)
    select session_id, user_id, status, v_until, ended_at
      from public.status_periods
     where session_id = v_session.id and started_at < v_since
       and ended_at is not null and ended_at > v_until;
  end if;

  update public.status_periods
     set ended_at = v_since
   where session_id = v_session.id
     and started_at < v_since
     and coalesce(ended_at, 'infinity'::timestamptz) > v_since;

  -- 3) فترة "بعيد"
  insert into public.status_periods (session_id, user_id, status, started_at, ended_at)
  values (v_session.id, v_uid, 'away', v_since, v_until);

  -- 4) إذا انتهى الخمول ولا توجد فترة مفتوحة بعده، نفتح فترة بالحالة السابقة
  if v_until is not null and not exists (
       select 1 from public.status_periods where session_id = v_session.id and ended_at is null) then
    insert into public.status_periods (session_id, user_id, status, started_at)
    values (v_session.id, v_uid, v_resume, v_until);
  end if;

  update public.work_sessions set last_heartbeat = now() where id = v_session.id
  returning * into v_session;
  return v_session;
end;
$$;

revoke execute on function public.record_idle_gap(timestamptz, timestamptz) from public, anon;
grant execute on function public.record_idle_gap(timestamptz, timestamptz) to authenticated, service_role;
