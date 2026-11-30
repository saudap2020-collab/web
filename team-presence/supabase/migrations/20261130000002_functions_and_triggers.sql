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
