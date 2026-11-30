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
