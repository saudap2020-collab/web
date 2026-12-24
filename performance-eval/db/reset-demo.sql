-- ⚠ للتجربة فقط: يحذف كل بيانات النظام (المخطط pe) ثم يعيد التثبيت مع البيانات التجريبية.
-- الدور pe_app وكلمة مروره تبقى كما هي، فلا حاجة لتعديل DATABASE_URL.
drop schema if exists pe cascade;

-- ملف واحد للصق في SQL Editor (Supabase أو أي PostgreSQL) — ناتج دمج db/migrations بالترتيب.
-- بعده: alter role pe_app with login password '...';  ثم (اختياري للتجربة) محتوى db/seed.sql
-- لقاعدة فيها بيانات حقيقية من نسخة سابقة: شغّل فقط ملفات db/migrations الجديدة غير المطبقة.

-- ===== db/migrations/001_schema.sql =====
-- =====================================================================
-- نظام تقييم الأداء الوظيفي — الجداول
-- كل الجداول في مخطط مستقل "pe" (غير معروض لـ PostgREST/anon في Supabase)
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists pe;

-- الدور الذي يتصل به التطبيق: بدون BYPASSRLS وليس مالك الجداول،
-- فتُطبَّق عليه سياسات RLS دائماً. (كلمة مروره تُضبط خارج الـ migrations)
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'pe_app') then
    create role pe_app nologin noinherit nobypassrls;
  end if;
end $$;

do $$ begin
  create type pe.user_role as enum ('employee', 'manager', 'hr');
exception when duplicate_object then null; end $$;

do $$ begin
  -- employee_to_manager: الموظف يقيّم مديره المباشر
  -- manager_to_employee: المدير يقيّم موظفه المباشر
  -- hr_to_employee:      الموارد البشرية تقيّم الموظف
  create type pe.eval_type as enum ('employee_to_manager', 'manager_to_employee', 'hr_to_employee');
exception when duplicate_object then null; end $$;

do $$ begin
  create type pe.eval_status as enum ('draft', 'submitted');
exception when duplicate_object then null; end $$;

do $$ begin
  create type pe.cycle_status as enum ('draft', 'open', 'closed');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
create table if not exists pe.departments (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);

create table if not exists pe.users (
  id              uuid primary key default gen_random_uuid(),
  email           text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  full_name       text not null check (length(trim(full_name)) between 2 and 120),
  password_hash   text not null,
  role            pe.user_role not null default 'employee',
  department_id   uuid references pe.departments(id) on delete set null,
  manager_id      uuid references pe.users(id) on delete set null,
  job_title       text,
  employee_no     text,
  is_active       boolean not null default true,
  failed_logins   int not null default 0,
  locked_until    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint users_not_own_manager check (manager_id is null or manager_id <> id)
);
create unique index if not exists users_email_key on pe.users (lower(email));
create index if not exists users_manager_idx on pe.users (manager_id);
create index if not exists users_department_idx on pe.users (department_id);

-- جلسات الدخول: نخزن بصمة SHA-256 للرمز فقط (الرمز نفسه في كوكي httpOnly)
create table if not exists pe.sessions (
  token_hash   text primary key,
  user_id      uuid not null references pe.users(id) on delete cascade,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at   timestamptz,
  user_agent   text
);
create index if not exists sessions_user_idx on pe.sessions (user_id);

-- إعدادات عامة (مثل مدة الخمول)
create table if not exists pe.settings (
  key   text primary key,
  value text not null
);
insert into pe.settings (key, value) values ('idle_timeout_minutes', '30'), ('session_max_hours', '12')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- دورات التقييم + وزن كل مجموعة في النتيجة النهائية
create table if not exists pe.cycles (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(trim(name)) between 2 and 120),
  kind            text not null default 'annual' check (kind in ('annual', 'semiannual', 'quarterly', 'other')),
  start_date      date not null,
  end_date        date not null,
  status          pe.cycle_status not null default 'draft',
  manager_weight  numeric(5,2) not null default 90 check (manager_weight between 0 and 100),
  hr_weight       numeric(5,2) not null default 10 check (hr_weight between 0 and 100),
  created_at      timestamptz not null default now(),
  constraint cycles_dates check (end_date >= start_date),
  constraint cycles_weights_sum check (manager_weight + hr_weight = 100)
);

-- الأسئلة: كل سؤال مرتبط بدورة ونوع تقييم واحد، وله وزن داخل مجموعته
create table if not exists pe.questions (
  id          uuid primary key default gen_random_uuid(),
  cycle_id    uuid not null references pe.cycles(id) on delete cascade,
  type        pe.eval_type not null,
  text        text not null check (length(trim(text)) between 2 and 500),
  weight      numeric(6,2) not null check (weight > 0),
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists questions_cycle_type_idx on pe.questions (cycle_id, type, sort_order);

-- سلّم التقديرات (من ملف الإكسل)
create table if not exists pe.rating_scale (
  id          uuid primary key default gen_random_uuid(),
  min_score   numeric(5,2) not null unique check (min_score between 0 and 100),
  label       text not null,
  description text
);

-- ---------------------------------------------------------------------
create table if not exists pe.evaluations (
  id            uuid primary key default gen_random_uuid(),
  cycle_id      uuid not null references pe.cycles(id) on delete restrict,
  type          pe.eval_type not null,
  evaluator_id  uuid not null references pe.users(id) on delete restrict,
  evaluatee_id  uuid not null references pe.users(id) on delete restrict,
  status        pe.eval_status not null default 'draft',
  general_note  text check (general_note is null or length(general_note) <= 4000),
  submitted_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint evaluations_not_self check (evaluator_id <> evaluatee_id),
  constraint evaluations_unique unique (cycle_id, type, evaluator_id, evaluatee_id)
);
create index if not exists evaluations_evaluator_idx on pe.evaluations (evaluator_id, cycle_id);
create index if not exists evaluations_evaluatee_idx on pe.evaluations (evaluatee_id, cycle_id);

create table if not exists pe.answers (
  evaluation_id uuid not null references pe.evaluations(id) on delete cascade,
  question_id   uuid not null references pe.questions(id) on delete restrict,
  score         numeric(5,2) check (score is null or score between 0 and 100),
  note          text check (note is null or length(note) <= 2000),
  updated_at    timestamptz not null default now(),
  primary key (evaluation_id, question_id)
);

-- ---------------------------------------------------------------------
-- سجل العمليات (Audit Log) — يُكتب من Triggers فقط
create table if not exists pe.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor_id    uuid,
  actor_name  text,
  action      text not null,
  entity      text not null,
  entity_id   text,
  details     jsonb
);
create index if not exists audit_log_at_idx on pe.audit_log (at desc);
create index if not exists audit_log_entity_idx on pe.audit_log (entity, entity_id);

-- ===== db/migrations/002_security.sql =====
-- =====================================================================
-- الدوال، التحقق، سجل العمليات، وسياسات Row Level Security
-- =====================================================================

-- ---------------------------------------------------------------------
-- الهوية: تُستخرج من رمز الجلسة المضبوط في الإعداد pe.session داخل نفس
-- المعاملة (set_config(..., true)). حتى لو أخطأ كود التطبيق فلا يستطيع
-- انتحال مستخدم آخر بدون رمز جلسة صالح.
-- ---------------------------------------------------------------------
create or replace function pe.setting_int(p_key text, p_default int)
returns int language sql stable security definer set search_path = pe, pg_temp as $$
  select coalesce((select value::int from pe.settings where key = p_key), p_default)
$$;

create or replace function pe.hash_token(p_token text)
returns text language sql immutable set search_path = pe, extensions, pg_temp as $$
  select encode(extensions.digest(p_token, 'sha256'), 'hex')
$$;

create or replace function pe.uid()
returns uuid language sql stable security definer set search_path = pe, extensions, pg_temp as $$
  select s.user_id
  from pe.sessions s
  join pe.users u on u.id = s.user_id
  where s.token_hash = pe.hash_token(nullif(current_setting('pe.session', true), ''))
    and s.revoked_at is null
    and s.last_seen_at > now() - make_interval(mins => pe.setting_int('idle_timeout_minutes', 30))
    and s.created_at   > now() - make_interval(hours => pe.setting_int('session_max_hours', 12))
    and u.is_active
$$;

create or replace function pe.my_role()
returns pe.user_role language sql stable security definer set search_path = pe, pg_temp as $$
  select role from pe.users where id = pe.uid()
$$;

create or replace function pe.is_hr()
returns boolean language sql stable security definer set search_path = pe, pg_temp as $$
  select coalesce(pe.my_role() = 'hr', false)
$$;

create or replace function pe.my_manager_id()
returns uuid language sql stable security definer set search_path = pe, pg_temp as $$
  select manager_id from pe.users where id = pe.uid()
$$;

create or replace function pe.today()
returns date language sql stable as $$
  select (now() at time zone 'Asia/Riyadh')::date
$$;

-- الدورة مفتوحة = حالتها "مفتوحة" واليوم ضمن تاريخ البداية والنهاية
create or replace function pe.cycle_is_open(p_cycle uuid)
returns boolean language sql stable security definer set search_path = pe, pg_temp as $$
  select coalesce((
    select c.status = 'open' and pe.today() between c.start_date and c.end_date
    from pe.cycles c where c.id = p_cycle
  ), false)
$$;

-- هل يحق للمقيّم تقييم هذا الشخص بهذا النوع؟ (العلاقة الحالية)
create or replace function pe.can_evaluate(p_type pe.eval_type, p_evaluator uuid, p_evaluatee uuid)
returns boolean language sql stable security definer set search_path = pe, pg_temp as $$
  select coalesce((
    select case p_type
      when 'employee_to_manager' then ev.role = 'employee' and ev.manager_id = ee.id and ee.role = 'manager'
      when 'manager_to_employee' then ev.role = 'manager' and ee.manager_id = ev.id and ee.role in ('employee', 'manager')
      when 'hr_to_employee'      then ev.role = 'hr' and ee.role in ('employee', 'manager')
    end
    from pe.users ev, pe.users ee
    where ev.id = p_evaluator and ee.id = p_evaluatee and ev.is_active and ee.is_active
  ), false)
$$;

create or replace function pe.rating_for(p_score numeric)
returns text language sql stable security definer set search_path = pe, pg_temp as $$
  select label from pe.rating_scale where p_score is not null and min_score <= p_score
  order by min_score desc limit 1
$$;

-- ---------------------------------------------------------------------
-- الدخول والخروج والجلسات
-- ---------------------------------------------------------------------
create or replace function pe.audit(p_action text, p_entity text, p_entity_id text, p_details jsonb, p_actor uuid default null)
returns void language plpgsql security definer set search_path = pe, pg_temp as $$
declare v_actor uuid := coalesce(p_actor, pe.uid());
begin
  insert into pe.audit_log (actor_id, actor_name, action, entity, entity_id, details)
  values (v_actor, (select full_name from pe.users where id = v_actor), p_action, p_entity, p_entity_id, p_details);
end $$;

-- يرجع {ok, token} أو {ok:false, reason}. لا يرمي استثناء حتى يُحفظ عدّاد المحاولات الفاشلة.
create or replace function pe.login(p_email text, p_password text, p_user_agent text default null)
returns jsonb language plpgsql security definer set search_path = pe, extensions, pg_temp as $$
declare
  u pe.users;
  v_token text;
begin
  select * into u from pe.users where lower(email) = lower(trim(p_email));
  if not found then
    perform extensions.crypt(coalesce(p_password, ''), extensions.gen_salt('bf', 10)); -- توقيت متقارب
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if u.locked_until is not null and u.locked_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  if u.password_hash <> extensions.crypt(coalesce(p_password, ''), u.password_hash) then
    update pe.users
       set failed_logins = failed_logins + 1,
           locked_until  = case when failed_logins + 1 >= 5 then now() + interval '15 minutes' end
     where id = u.id;
    perform pe.audit('login_failed', 'users', u.id::text, null, u.id);
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if not u.is_active then
    return jsonb_build_object('ok', false, 'reason', 'disabled');
  end if;

  update pe.users set failed_logins = 0, locked_until = null where id = u.id;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into pe.sessions (token_hash, user_id, user_agent) values (pe.hash_token(v_token), u.id, left(p_user_agent, 300));
  delete from pe.sessions where user_id = u.id and (revoked_at is not null or last_seen_at < now() - interval '2 days');
  perform pe.audit('login', 'users', u.id::text, null, u.id);
  return jsonb_build_object('ok', true, 'token', v_token);
end $$;

-- يُستدعى أول كل طلب: يتحقق من الجلسة ويحدّث آخر نشاط (مرة كل دقيقة كحد أقصى)
create or replace function pe.touch_session()
returns table (id uuid, full_name text, email text, role pe.user_role, idle_minutes int)
language plpgsql security definer set search_path = pe, pg_temp as $$
declare v_uid uuid := pe.uid();
begin
  if v_uid is null then return; end if;
  update pe.sessions set last_seen_at = now()
   where token_hash = pe.hash_token(current_setting('pe.session', true))
     and last_seen_at < now() - interval '60 seconds';
  return query select u.id, u.full_name, u.email, u.role, pe.setting_int('idle_timeout_minutes', 30)
                 from pe.users u where u.id = v_uid;
end $$;

create or replace function pe.logout()
returns void language plpgsql security definer set search_path = pe, pg_temp as $$
declare v_uid uuid := pe.uid();
begin
  update pe.sessions set revoked_at = now()
   where token_hash = pe.hash_token(nullif(current_setting('pe.session', true), '')) and revoked_at is null;
  if v_uid is not null then perform pe.audit('logout', 'users', v_uid::text, null, v_uid); end if;
end $$;

create or replace function pe.check_password_strength(p text)
returns void language plpgsql immutable as $$
begin
  if p is null or length(p) < 8 or p !~ '[0-9]' or p !~ '[^0-9]' then
    raise exception 'كلمة المرور لازم تكون 8 خانات على الأقل وفيها حروف وأرقام' using errcode = '22023';
  end if;
end $$;

create or replace function pe.change_my_password(p_old text, p_new text)
returns void language plpgsql security definer set search_path = pe, extensions, pg_temp as $$
declare v_uid uuid := pe.uid(); v_hash text;
begin
  if v_uid is null then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select password_hash into v_hash from pe.users where id = v_uid;
  if v_hash <> extensions.crypt(coalesce(p_old, ''), v_hash) then
    raise exception 'كلمة المرور الحالية غير صحيحة' using errcode = '22023';
  end if;
  perform pe.check_password_strength(p_new);
  update pe.users set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)) where id = v_uid;
  -- إنهاء الجلسات الأخرى
  update pe.sessions set revoked_at = now()
   where user_id = v_uid and revoked_at is null and token_hash <> pe.hash_token(current_setting('pe.session', true));
  perform pe.audit('password_changed', 'users', v_uid::text, null);
end $$;

create or replace function pe.hr_create_user(
  p_email text, p_full_name text, p_role pe.user_role, p_department uuid, p_manager uuid,
  p_job_title text, p_employee_no text, p_password text)
returns uuid language plpgsql security definer set search_path = pe, extensions, pg_temp as $$
declare v_id uuid;
begin
  if not pe.is_hr() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  perform pe.check_password_strength(p_password);
  insert into pe.users (email, full_name, role, department_id, manager_id, job_title, employee_no, password_hash)
  values (lower(trim(p_email)), trim(p_full_name), p_role, p_department, p_manager, nullif(trim(p_job_title), ''),
          nullif(trim(p_employee_no), ''), extensions.crypt(p_password, extensions.gen_salt('bf', 10)))
  returning id into v_id;
  return v_id;
end $$;

create or replace function pe.hr_set_password(p_user uuid, p_new text)
returns void language plpgsql security definer set search_path = pe, extensions, pg_temp as $$
begin
  if not pe.is_hr() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  perform pe.check_password_strength(p_new);
  update pe.users set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)),
                      failed_logins = 0, locked_until = null
   where id = p_user;
  if not found then raise exception 'المستخدم غير موجود' using errcode = 'P0002'; end if;
  update pe.sessions set revoked_at = now() where user_id = p_user and revoked_at is null;
  perform pe.audit('password_reset', 'users', p_user::text, null);
end $$;

-- إعادة تقييم مُرسل إلى مسودة (HR فقط، والدورة مفتوحة)
create or replace function pe.hr_reopen_evaluation(p_evaluation uuid)
returns void language plpgsql security definer set search_path = pe, pg_temp as $$
declare e pe.evaluations;
begin
  if not pe.is_hr() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select * into e from pe.evaluations where id = p_evaluation;
  if not found then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if not pe.cycle_is_open(e.cycle_id) then raise exception 'الدورة مغلقة، لا يمكن تعديل التقييم' using errcode = '55000'; end if;
  perform set_config('pe.allow_reopen', 'on', true);
  update pe.evaluations set status = 'draft', submitted_at = null where id = p_evaluation;
  perform set_config('pe.allow_reopen', '', true);
end $$;

-- ---------------------------------------------------------------------
-- التحقق (Triggers)
-- ---------------------------------------------------------------------
create or replace function pe.trg_touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create or replace function pe.trg_users_guard()
returns trigger language plpgsql security definer set search_path = pe, pg_temp as $$
begin
  if new.manager_id is not null and not exists (
       select 1 from pe.users where id = new.manager_id and role = 'manager') then
    raise exception 'المدير المباشر لازم يكون مستخدم بدور «مدير»' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    if pe.uid() = old.id and (new.role <> old.role or not new.is_active) then
      raise exception 'لا يمكنك تغيير دورك أو تعطيل حسابك' using errcode = '22023';
    end if;
    if old.role = 'manager' and new.role <> 'manager' and exists (select 1 from pe.users where manager_id = old.id) then
      raise exception 'هذا المدير مربوط به موظفون؛ انقلهم لمدير آخر أولاً' using errcode = '22023';
    end if;
    if not new.is_active and old.is_active then
      update pe.sessions set revoked_at = now() where user_id = new.id and revoked_at is null;
    end if;
  end if;
  new.email := lower(trim(new.email));
  return new;
end $$;

drop trigger if exists users_guard on pe.users;
create trigger users_guard before insert or update on pe.users
  for each row execute function pe.trg_users_guard();
drop trigger if exists users_updated_at on pe.users;
create trigger users_updated_at before update on pe.users
  for each row execute function pe.trg_touch_updated_at();

create or replace function pe.trg_evaluations_guard()
returns trigger language plpgsql security definer set search_path = pe, pg_temp as $$
declare v_missing int;
begin
  if tg_op = 'INSERT' then
    if not pe.can_evaluate(new.type, new.evaluator_id, new.evaluatee_id) then
      raise exception 'لا تملك صلاحية تقييم هذا الشخص' using errcode = '42501';
    end if;
    if not pe.cycle_is_open(new.cycle_id) then
      raise exception 'دورة التقييم غير مفتوحة' using errcode = '55000';
    end if;
    if new.status <> 'draft' then
      raise exception 'التقييم يبدأ كمسودة' using errcode = '22023';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.cycle_id <> old.cycle_id or new.type <> old.type
     or new.evaluator_id <> old.evaluator_id or new.evaluatee_id <> old.evaluatee_id then
    raise exception 'لا يمكن تغيير بيانات التقييم الأساسية' using errcode = '22023';
  end if;
  if not pe.cycle_is_open(old.cycle_id) then
    raise exception 'الدورة مغلقة، لا يمكن تعديل التقييم' using errcode = '55000';
  end if;
  if old.status = 'submitted' then
    if new.status = 'draft' and current_setting('pe.allow_reopen', true) = 'on' then
      new.updated_at := now();
      return new;
    end if;
    raise exception 'التقييم مُرسل نهائياً ولا يمكن تعديله' using errcode = '55000';
  end if;
  if new.status = 'submitted' then
    select count(*) into v_missing
      from pe.questions q
     where q.cycle_id = new.cycle_id and q.type = new.type and q.is_active
       and not exists (select 1 from pe.answers a where a.evaluation_id = new.id and a.question_id = q.id and a.score is not null);
    if v_missing > 0 then
      raise exception 'باقي % سؤال بدون درجة', v_missing using errcode = '22023';
    end if;
    new.submitted_at := now();
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists evaluations_guard on pe.evaluations;
create trigger evaluations_guard before insert or update on pe.evaluations
  for each row execute function pe.trg_evaluations_guard();

create or replace function pe.trg_answers_guard()
returns trigger language plpgsql security definer set search_path = pe, pg_temp as $$
declare e pe.evaluations; q pe.questions; r record;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  select * into e from pe.evaluations where id = r.evaluation_id;
  if e.status <> 'draft' then
    raise exception 'التقييم مُرسل نهائياً ولا يمكن تعديله' using errcode = '55000';
  end if;
  if not pe.cycle_is_open(e.cycle_id) then
    raise exception 'الدورة مغلقة، لا يمكن تعديل التقييم' using errcode = '55000';
  end if;
  if tg_op <> 'DELETE' then
    select * into q from pe.questions where id = new.question_id;
    if q.cycle_id <> e.cycle_id or q.type <> e.type or not q.is_active then
      raise exception 'السؤال لا يخص هذا التقييم' using errcode = '22023';
    end if;
    new.updated_at := now();
    return new;
  end if;
  return old;
end $$;

drop trigger if exists answers_guard on pe.answers;
create trigger answers_guard before insert or update or delete on pe.answers
  for each row execute function pe.trg_answers_guard();

-- لا يُعدَّل شيء في دورة مغلقة (الأسئلة والأوزان)
create or replace function pe.trg_questions_guard()
returns trigger language plpgsql security definer set search_path = pe, pg_temp as $$
declare v_cycle uuid := case when tg_op = 'DELETE' then old.cycle_id else new.cycle_id end;
begin
  if (select status from pe.cycles where id = v_cycle) = 'closed'
     or (tg_op = 'UPDATE' and (select status from pe.cycles where id = old.cycle_id) = 'closed') then
    raise exception 'الدورة مغلقة، لا يمكن تعديل الأسئلة' using errcode = '55000';
  end if;
  if tg_op = 'UPDATE' and (new.type <> old.type or new.cycle_id <> old.cycle_id)
     and exists (select 1 from pe.answers where question_id = old.id) then
    raise exception 'لا يمكن نقل سؤال عليه إجابات' using errcode = '22023';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists questions_guard on pe.questions;
create trigger questions_guard before insert or update or delete on pe.questions
  for each row execute function pe.trg_questions_guard();

create or replace function pe.trg_cycles_guard()
returns trigger language plpgsql as $$
begin
  if old.status = 'closed' and new.status = 'closed'
     and (new.manager_weight <> old.manager_weight or new.hr_weight <> old.hr_weight
          or new.start_date <> old.start_date or new.end_date <> old.end_date) then
    raise exception 'الدورة مغلقة؛ أعد فتحها أولاً للتعديل' using errcode = '55000';
  end if;
  return new;
end $$;

drop trigger if exists cycles_guard on pe.cycles;
create trigger cycles_guard before update on pe.cycles
  for each row execute function pe.trg_cycles_guard();

-- ---------------------------------------------------------------------
-- سجل العمليات لكل إضافة/تعديل/حذف
-- ---------------------------------------------------------------------
create or replace function pe.trg_audit()
returns trigger language plpgsql security definer set search_path = pe, pg_temp as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - 'password_hash' - 'failed_logins' - 'locked_until' end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - 'password_hash' - 'failed_logins' - 'locked_until' end;
  v_id text;
  v_changes jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(n.key, jsonb_build_object('من', v_old -> n.key, 'إلى', n.value))
      into v_changes
      from jsonb_each(v_new) n
     where n.key not in ('updated_at') and (v_old -> n.key) is distinct from n.value;
    if v_changes is null then return new; end if; -- تحديث بدون تغيير فعلي (مثلاً عداد الدخول)
  end if;
  v_id := case when tg_table_name = 'answers' then coalesce(v_new, v_old) ->> 'evaluation_id'
               else coalesce(coalesce(v_new, v_old) ->> 'id', coalesce(v_new, v_old) ->> 'key') end;
  perform pe.audit(
    lower(tg_op), tg_table_name, v_id,
    case tg_op when 'INSERT' then v_new when 'DELETE' then v_old else v_changes end
      || case when tg_table_name = 'answers' then jsonb_build_object('question_id', coalesce(v_new, v_old) ->> 'question_id') else '{}'::jsonb end);
  return case when tg_op = 'DELETE' then old else new end;
end $$;

do $$
declare t text;
begin
  foreach t in array array['users', 'departments', 'cycles', 'questions', 'rating_scale', 'evaluations', 'answers', 'settings'] loop
    execute format('drop trigger if exists audit on pe.%I', t);
    execute format('create trigger audit after insert or update or delete on pe.%I for each row execute function pe.trg_audit()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- النتائج
-- ---------------------------------------------------------------------
-- نتيجة كل تقييم (0-100) = Σ(الدرجة × وزن السؤال) ÷ Σ(أوزان الأسئلة المجابة)
-- security_invoker: تخضع لسياسات RLS للمستخدم الذي يستعلم
create or replace view pe.evaluation_scores with (security_invoker = on) as
select e.id as evaluation_id,
       round(sum(a.score * q.weight) / nullif(sum(q.weight) filter (where a.score is not null), 0), 2) as score,
       count(a.score) as answered,
       (select count(*) from pe.questions q2 where q2.cycle_id = e.cycle_id and q2.type = e.type and q2.is_active) as total
from pe.evaluations e
left join pe.answers a on a.evaluation_id = e.id
left join pe.questions q on q.id = a.question_id and q.is_active
group by e.id;

-- النتائج النهائية لكل موظف في دورة — للموارد البشرية فقط (403 لغيرها)
create or replace function pe.hr_cycle_results(p_cycle uuid)
returns table (
  employee_id uuid, full_name text, employee_no text, job_title text, role pe.user_role,
  department_id uuid, department_name text, manager_id uuid, manager_name text,
  manager_eval_status text, manager_score numeric,
  hr_eval_status text, hr_score numeric,
  final_score numeric, rating text,
  as_manager_score numeric, as_manager_submitted int, as_manager_expected int)
language plpgsql stable security definer set search_path = pe, pg_temp as $$
begin
  if not pe.is_hr() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  return query
  with c as (select * from pe.cycles where id = p_cycle),
  s as (
    select e.id, e.type, e.evaluatee_id, e.status,
           (select round(sum(a.score * q.weight) / nullif(sum(q.weight), 0), 2)
              from pe.answers a join pe.questions q on q.id = a.question_id and q.is_active
             where a.evaluation_id = e.id and a.score is not null) as score
    from pe.evaluations e where e.cycle_id = p_cycle
  ),
  agg as (
    select evaluatee_id, type,
           round(avg(score) filter (where status = 'submitted'), 2) as score,
           count(*) filter (where status = 'submitted')::int as submitted,
           count(*)::int as started
    from s group by evaluatee_id, type
  )
  select u.id, u.full_name, u.employee_no, u.job_title, u.role,
         u.department_id, d.name, u.manager_id, m.full_name,
         case when am.submitted > 0 then 'submitted' when am.started > 0 then 'draft' else 'not_started' end,
         am.score,
         case when ah.submitted > 0 then 'submitted' when ah.started > 0 then 'draft' else 'not_started' end,
         ah.score,
         case when am.score is not null and ah.score is not null
              then round(am.score * c.manager_weight / 100 + ah.score * c.hr_weight / 100, 2) end,
         case when am.score is not null and ah.score is not null
              then pe.rating_for(round(am.score * c.manager_weight / 100 + ah.score * c.hr_weight / 100, 2)) end,
         ae.score, coalesce(ae.submitted, 0),
         case when u.role = 'manager'
              then (select count(*)::int from pe.users r where r.manager_id = u.id and r.role = 'employee' and r.is_active) else 0 end
  from c
  cross join pe.users u
  left join pe.departments d on d.id = u.department_id
  left join pe.users m on m.id = u.manager_id
  left join agg am on am.evaluatee_id = u.id and am.type = 'manager_to_employee'
  left join agg ah on ah.evaluatee_id = u.id and ah.type = 'hr_to_employee'
  left join agg ae on ae.evaluatee_id = u.id and ae.type = 'employee_to_manager'
  where u.role in ('employee', 'manager')
    and (u.is_active or exists (select 1 from s where s.evaluatee_id = u.id))
  order by d.name nulls last, u.full_name;
end $$;

-- ---------------------------------------------------------------------
-- الصلاحيات (GRANT) — أقل صلاحية ممكنة لدور التطبيق
-- ---------------------------------------------------------------------
revoke all on schema pe from public;
revoke all on all tables in schema pe from public;
revoke all on all functions in schema pe from public;
grant usage on schema pe to pe_app;

-- users: بدون password_hash / failed_logins / locked_until
grant select (id, email, full_name, role, department_id, manager_id, job_title, employee_no, is_active, created_at, updated_at)
  on pe.users to pe_app;
grant update (email, full_name, role, department_id, manager_id, job_title, employee_no, is_active) on pe.users to pe_app;
grant select, insert, update, delete on pe.departments to pe_app;
grant select, insert, update, delete on pe.cycles to pe_app;
grant select, insert, update, delete on pe.questions to pe_app;
grant select, insert, update, delete on pe.rating_scale to pe_app;
grant select (key, value), update (value) on pe.settings to pe_app;
grant select, insert, update on pe.evaluations to pe_app;
grant select, insert, update, delete on pe.answers to pe_app;
grant select on pe.audit_log to pe_app;
grant select on pe.evaluation_scores to pe_app;
-- لا صلاحية على pe.sessions إطلاقاً (عبر الدوال فقط)

grant execute on function
  pe.uid(), pe.my_role(), pe.is_hr(), pe.my_manager_id(), pe.today(), pe.cycle_is_open(uuid),
  pe.can_evaluate(pe.eval_type, uuid, uuid), pe.rating_for(numeric), pe.setting_int(text, int),
  pe.login(text, text, text), pe.touch_session(), pe.logout(), pe.change_my_password(text, text),
  pe.hr_create_user(text, text, pe.user_role, uuid, uuid, text, text, text), pe.hr_set_password(uuid, text),
  pe.hr_reopen_evaluation(uuid), pe.hr_cycle_results(uuid), pe.check_password_strength(text), pe.hash_token(text)
to pe_app;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table pe.users        enable row level security;
alter table pe.departments  enable row level security;
alter table pe.sessions     enable row level security;
alter table pe.settings     enable row level security;
alter table pe.cycles       enable row level security;
alter table pe.questions    enable row level security;
alter table pe.rating_scale enable row level security;
alter table pe.evaluations  enable row level security;
alter table pe.answers      enable row level security;
alter table pe.audit_log    enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'pe' loop
    execute format('drop policy %I on pe.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- users: نفسك + (المدير: موظفوه المباشرون) + (الموظف: مديره المباشر) + HR الكل
create policy users_select on pe.users for select to pe_app using (
  id = (select pe.uid())
  or manager_id = (select pe.uid())
  or id = (select pe.my_manager_id())
  or (select pe.is_hr())
);
create policy users_update on pe.users for update to pe_app
  using ((select pe.is_hr())) with check ((select pe.is_hr()));

-- departments / cycles / rating scale: القراءة لأي مستخدم مسجّل، والكتابة HR
create policy departments_select on pe.departments for select to pe_app using ((select pe.uid()) is not null);
create policy departments_write  on pe.departments for all to pe_app using ((select pe.is_hr())) with check ((select pe.is_hr()));
create policy cycles_select on pe.cycles for select to pe_app using ((select pe.uid()) is not null);
create policy cycles_write  on pe.cycles for all to pe_app using ((select pe.is_hr())) with check ((select pe.is_hr()));
create policy scale_select on pe.rating_scale for select to pe_app using ((select pe.uid()) is not null);
create policy scale_write  on pe.rating_scale for all to pe_app using ((select pe.is_hr())) with check ((select pe.is_hr()));
create policy settings_select on pe.settings for select to pe_app using ((select pe.uid()) is not null);
create policy settings_write  on pe.settings for update to pe_app using ((select pe.is_hr())) with check ((select pe.is_hr()));

-- questions: كل دور يشوف أسئلة النوع اللي يعبيه فقط، وHR الكل
create policy questions_select on pe.questions for select to pe_app using (
  (select pe.is_hr())
  or (type = 'employee_to_manager' and (select pe.my_role()) = 'employee')
  or (type = 'manager_to_employee' and (select pe.my_role()) = 'manager')
);
create policy questions_write on pe.questions for all to pe_app
  using ((select pe.is_hr())) with check ((select pe.is_hr()));

-- evaluations: المقيّم يشوف تقييماته فقط، وHR تشوف الكل.
-- الشخص المُقيَّم لا يرى ما كُتب عنه.
create policy evaluations_select on pe.evaluations for select to pe_app using (
  evaluator_id = (select pe.uid()) or (select pe.is_hr())
);
create policy evaluations_insert on pe.evaluations for insert to pe_app with check (
  evaluator_id = (select pe.uid())
  and status = 'draft'
  and pe.cycle_is_open(cycle_id)
  and pe.can_evaluate(type, evaluator_id, evaluatee_id)
);
create policy evaluations_update on pe.evaluations for update to pe_app
  using (evaluator_id = (select pe.uid()) and status = 'draft' and pe.cycle_is_open(cycle_id))
  with check (evaluator_id = (select pe.uid()) and pe.cycle_is_open(cycle_id));

-- answers: تتبع التقييم؛ التعديل لصاحب التقييم وهو مسودة والدورة مفتوحة
create policy answers_select on pe.answers for select to pe_app using (
  exists (select 1 from pe.evaluations e where e.id = evaluation_id
          and (e.evaluator_id = (select pe.uid()) or (select pe.is_hr())))
);
create policy answers_write on pe.answers for all to pe_app
  using (exists (select 1 from pe.evaluations e where e.id = evaluation_id
                 and e.evaluator_id = (select pe.uid()) and e.status = 'draft' and pe.cycle_is_open(e.cycle_id)))
  with check (exists (select 1 from pe.evaluations e where e.id = evaluation_id
                 and e.evaluator_id = (select pe.uid()) and e.status = 'draft' and pe.cycle_is_open(e.cycle_id)));

-- audit_log: HR قراءة فقط
create policy audit_select on pe.audit_log for select to pe_app using ((select pe.is_hr()));

-- sessions: لا سياسات = لا وصول مباشر

-- تسجيل عمليات التصدير في سجل العمليات (HR فقط)
create or replace function pe.log_export(p_details jsonb)
returns void language plpgsql security definer set search_path = pe, pg_temp as $$
begin
  if not pe.is_hr() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  perform pe.audit('export', 'reports', null, p_details);
end $$;
grant execute on function pe.log_export(jsonb) to pe_app;

-- ===== db/migrations/003_levels.sql =====
-- =====================================================================
-- 003: المستويات الوظيفية + صلاحية HR + صلاحية تعديل البنود والأوزان
--
-- المستويات: رئيس تنفيذي/مدير إدارات ← مدير إدارة ← مدير قسم ← موظف
-- - كل شخص يقيّم موظفيه المباشرين، ويقيّم مديره المباشر.
-- - HR صلاحية (is_hr) تُعطى لأي مستخدم: يقيّم الجميع بأسئلة HR ويشوف كل النتائج.
-- - تعديل البنود والأوزان وسلّم التقديرات صلاحية مستقلة (can_manage_criteria).
-- - يمكن تخصيص أي بند لمستوى معيّن (أو تركه لكل المستويات).
--
-- آمن على قاعدة فيها بيانات (يحوّل role القديم): hr → is_hr، manager → مدير إدارة.
-- =====================================================================

create table if not exists pe.schema_migrations (name text primary key, applied_at timestamptz not null default now());
insert into pe.schema_migrations (name) values ('001_schema.sql'), ('002_security.sql') on conflict do nothing;

do $$ begin
  create type pe.job_level as enum ('ceo', 'director', 'section_manager', 'employee');
exception when duplicate_object then null; end $$;

alter table pe.users add column if not exists level pe.job_level not null default 'employee';
alter table pe.users add column if not exists is_hr boolean not null default false;
alter table pe.users add column if not exists can_manage_criteria boolean not null default false;

-- تحويل البيانات القديمة (role) ثم حذف العمود
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'pe' and table_name = 'users' and column_name = 'role') then
    alter table pe.users disable trigger users_guard;
    alter table pe.users disable trigger audit;
    update pe.users set level = 'director' where role::text = 'manager';
    update pe.users set is_hr = true, can_manage_criteria = true where role::text = 'hr';
    alter table pe.users enable trigger users_guard;
    alter table pe.users enable trigger audit;
  end if;
end $$;

-- الدوال القديمة التي تعتمد على role
drop function if exists pe.touch_session();
drop function if exists pe.hr_cycle_results(uuid);
drop function if exists pe.hr_create_user(text, text, pe.user_role, uuid, uuid, text, text, text);
drop policy if exists questions_select on pe.questions;
drop function if exists pe.my_role();
alter table pe.users drop column if exists role;
drop type if exists pe.user_role;

-- مستوى البند (فارغ = كل المستويات) ومستوى المُقيَّم وقت بدء التقييم
alter table pe.questions add column if not exists target_level pe.job_level;
alter table pe.evaluations add column if not exists evaluatee_level pe.job_level;
alter table pe.evaluations disable trigger user;
update pe.evaluations e set evaluatee_level = u.level from pe.users u where u.id = e.evaluatee_id and e.evaluatee_level is null;
alter table pe.evaluations enable trigger user;
alter table pe.evaluations alter column evaluatee_level set not null;

-- ---------------------------------------------------------------------
create or replace function pe.level_rank(p pe.job_level)
returns int language sql immutable as $$
  select case p when 'ceo' then 4 when 'director' then 3 when 'section_manager' then 2 else 1 end
$$;

create or replace function pe.is_hr()
returns boolean language sql stable security definer set search_path = pe, pg_temp as $$
  select coalesce((select is_hr from pe.users where id = pe.uid()), false)
$$;

create or replace function pe.can_manage_criteria()
returns boolean language sql stable security definer set search_path = pe, pg_temp as $$
  select coalesce((select can_manage_criteria from pe.users where id = pe.uid()), false)
$$;

-- العلاقة الحالية تحدد من يقيّم من (وليس الدور)
create or replace function pe.can_evaluate(p_type pe.eval_type, p_evaluator uuid, p_evaluatee uuid)
returns boolean language sql stable security definer set search_path = pe, pg_temp as $$
  select coalesce((
    select case p_type
      when 'employee_to_manager' then ev.manager_id = ee.id
      when 'manager_to_employee' then ee.manager_id = ev.id
      when 'hr_to_employee'      then ev.is_hr
    end
    from pe.users ev, pe.users ee
    where ev.id = p_evaluator and ee.id = p_evaluatee and ev.id <> ee.id and ev.is_active and ee.is_active
  ), false)
$$;

-- البنود التي تخص تقييماً معيّناً: نفس الدورة والنوع، ولمستوى المُقيَّم أو لكل المستويات
create or replace function pe.question_applies(q pe.questions, e pe.evaluations)
returns boolean language sql immutable as $$
  select q.cycle_id = e.cycle_id and q.type = e.type and (q.target_level is null or q.target_level = e.evaluatee_level)
$$;

create function pe.touch_session()
returns table (id uuid, full_name text, email text, level pe.job_level, is_hr boolean, can_manage_criteria boolean,
               manager_id uuid, reports int, idle_minutes int)
language plpgsql security definer set search_path = pe, pg_temp as $$
declare v_uid uuid := pe.uid();
begin
  if v_uid is null then return; end if;
  update pe.sessions set last_seen_at = now()
   where token_hash = pe.hash_token(current_setting('pe.session', true))
     and last_seen_at < now() - interval '60 seconds';
  return query
    select u.id, u.full_name, u.email, u.level, u.is_hr, u.can_manage_criteria, u.manager_id,
           (select count(*)::int from pe.users r where r.manager_id = u.id and r.is_active),
           pe.setting_int('idle_timeout_minutes', 30)
      from pe.users u where u.id = v_uid;
end $$;

create function pe.hr_create_user(
  p_email text, p_full_name text, p_level pe.job_level, p_is_hr boolean, p_can_manage_criteria boolean,
  p_department uuid, p_manager uuid, p_job_title text, p_employee_no text, p_password text)
returns uuid language plpgsql security definer set search_path = pe, extensions, pg_temp as $$
declare v_id uuid;
begin
  if not pe.is_hr() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if p_can_manage_criteria and not pe.can_manage_criteria() then
    raise exception 'فقط صاحب صلاحية البنود والأوزان يقدر يمنحها' using errcode = '42501';
  end if;
  perform pe.check_password_strength(p_password);
  insert into pe.users (email, full_name, level, is_hr, can_manage_criteria, department_id, manager_id, job_title, employee_no, password_hash)
  values (lower(trim(p_email)), trim(p_full_name), p_level, coalesce(p_is_hr, false), coalesce(p_can_manage_criteria, false),
          p_department, p_manager, nullif(trim(p_job_title), ''), nullif(trim(p_employee_no), ''),
          extensions.crypt(p_password, extensions.gen_salt('bf', 10)))
  returning id into v_id;
  return v_id;
end $$;

-- نسخ البنود من دورة لدورة جديدة (نسخ وليس تعديل؛ متاح لـ HR)
create or replace function pe.copy_cycle_questions(p_target uuid, p_source uuid)
returns int language plpgsql security definer set search_path = pe, pg_temp as $$
declare n int;
begin
  if not pe.is_hr() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if exists (select 1 from pe.questions where cycle_id = p_target) then
    raise exception 'الدورة فيها بنود مسبقاً' using errcode = '22023';
  end if;
  insert into pe.questions (cycle_id, type, text, weight, sort_order, target_level)
  select p_target, type, text, weight, sort_order, target_level from pe.questions where cycle_id = p_source and is_active;
  get diagnostics n = row_count;
  update pe.cycles t set manager_weight = s.manager_weight, hr_weight = s.hr_weight
    from pe.cycles s where t.id = p_target and s.id = p_source;
  return n;
end $$;

create or replace function pe.trg_users_guard()
returns trigger language plpgsql security definer set search_path = pe, pg_temp as $$
declare v_mgr_level pe.job_level;
begin
  if new.manager_id is not null then
    select level into v_mgr_level from pe.users where id = new.manager_id;
    if v_mgr_level is null then raise exception 'المدير المباشر غير موجود' using errcode = '22023'; end if;
    if pe.level_rank(v_mgr_level) <= pe.level_rank(new.level) then
      raise exception 'المدير المباشر لازم يكون بمستوى أعلى من مستوى الموظف' using errcode = '22023';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if pe.uid() = old.id and (new.level <> old.level or new.is_hr <> old.is_hr
        or new.can_manage_criteria <> old.can_manage_criteria or not new.is_active) then
      raise exception 'لا يمكنك تغيير مستواك أو صلاحياتك أو تعطيل حسابك' using errcode = '22023';
    end if;
    if new.can_manage_criteria <> old.can_manage_criteria and pe.uid() is not null and not pe.can_manage_criteria() then
      raise exception 'فقط صاحب صلاحية البنود والأوزان يقدر يمنحها أو يسحبها' using errcode = '42501';
    end if;
    if new.level <> old.level and exists (
         select 1 from pe.users r where r.manager_id = old.id and pe.level_rank(r.level) >= pe.level_rank(new.level)) then
      raise exception 'فيه موظفون تحت هذا الشخص بمستوى مساوٍ أو أعلى من المستوى الجديد؛ عدّل ربطهم أولاً' using errcode = '22023';
    end if;
    if not new.is_active and old.is_active then
      update pe.sessions set revoked_at = now() where user_id = new.id and revoked_at is null;
    end if;
  elsif tg_op = 'INSERT' and new.can_manage_criteria and pe.uid() is not null and not pe.can_manage_criteria() then
    raise exception 'فقط صاحب صلاحية البنود والأوزان يقدر يمنحها' using errcode = '42501';
  end if;
  new.email := lower(trim(new.email));
  return new;
end $$;

create or replace function pe.trg_evaluations_guard()
returns trigger language plpgsql security definer set search_path = pe, pg_temp as $$
declare v_missing int;
begin
  if tg_op = 'INSERT' then
    if not pe.can_evaluate(new.type, new.evaluator_id, new.evaluatee_id) then
      raise exception 'لا تملك صلاحية تقييم هذا الشخص' using errcode = '42501';
    end if;
    if not pe.cycle_is_open(new.cycle_id) then
      raise exception 'دورة التقييم غير مفتوحة' using errcode = '55000';
    end if;
    if new.status <> 'draft' then
      raise exception 'التقييم يبدأ كمسودة' using errcode = '22023';
    end if;
    new.evaluatee_level := (select level from pe.users where id = new.evaluatee_id);
    return new;
  end if;

  if new.cycle_id <> old.cycle_id or new.type <> old.type or new.evaluatee_level <> old.evaluatee_level
     or new.evaluator_id <> old.evaluator_id or new.evaluatee_id <> old.evaluatee_id then
    raise exception 'لا يمكن تغيير بيانات التقييم الأساسية' using errcode = '22023';
  end if;
  if not pe.cycle_is_open(old.cycle_id) then
    raise exception 'الدورة مغلقة، لا يمكن تعديل التقييم' using errcode = '55000';
  end if;
  if old.status = 'submitted' then
    if new.status = 'draft' and current_setting('pe.allow_reopen', true) = 'on' then
      new.updated_at := now();
      return new;
    end if;
    raise exception 'التقييم مُرسل نهائياً ولا يمكن تعديله' using errcode = '55000';
  end if;
  if new.status = 'submitted' then
    select count(*) into v_missing
      from pe.questions q
     where q.is_active and pe.question_applies(q, new)
       and not exists (select 1 from pe.answers a where a.evaluation_id = new.id and a.question_id = q.id and a.score is not null);
    if v_missing > 0 then
      raise exception 'باقي % سؤال بدون درجة', v_missing using errcode = '22023';
    end if;
    new.submitted_at := now();
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function pe.trg_answers_guard()
returns trigger language plpgsql security definer set search_path = pe, pg_temp as $$
declare e pe.evaluations; q pe.questions; r record;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  select * into e from pe.evaluations where id = r.evaluation_id;
  if e.status <> 'draft' then
    raise exception 'التقييم مُرسل نهائياً ولا يمكن تعديله' using errcode = '55000';
  end if;
  if not pe.cycle_is_open(e.cycle_id) then
    raise exception 'الدورة مغلقة، لا يمكن تعديل التقييم' using errcode = '55000';
  end if;
  if tg_op <> 'DELETE' then
    select * into q from pe.questions where id = new.question_id;
    if not q.is_active or not pe.question_applies(q, e) then
      raise exception 'السؤال لا يخص هذا التقييم' using errcode = '22023';
    end if;
    new.updated_at := now();
    return new;
  end if;
  return old;
end $$;

-- أوزان المجموعات: فقط لصاحب صلاحية البنود والأوزان
create or replace function pe.trg_cycles_guard()
returns trigger language plpgsql security definer set search_path = pe, pg_temp as $$
begin
  if (new.manager_weight <> old.manager_weight or new.hr_weight <> old.hr_weight)
     and pe.uid() is not null and not pe.can_manage_criteria() then
    raise exception 'تعديل الأوزان فقط لصاحب صلاحية البنود والأوزان' using errcode = '42501';
  end if;
  if old.status = 'closed' and new.status = 'closed'
     and (new.manager_weight <> old.manager_weight or new.hr_weight <> old.hr_weight
          or new.start_date <> old.start_date or new.end_date <> old.end_date) then
    raise exception 'الدورة مغلقة؛ أعد فتحها أولاً للتعديل' using errcode = '55000';
  end if;
  return new;
end $$;

-- إنشاء دورة: من لا يملك صلاحية البنود تأخذ دورته الأوزان الافتراضية
create or replace function pe.trg_cycles_insert_guard()
returns trigger language plpgsql security definer set search_path = pe, pg_temp as $$
begin
  if pe.uid() is not null and not pe.can_manage_criteria() then
    new.manager_weight := 90;
    new.hr_weight := 10;
  end if;
  return new;
end $$;
drop trigger if exists cycles_insert_guard on pe.cycles;
create trigger cycles_insert_guard before insert on pe.cycles
  for each row execute function pe.trg_cycles_insert_guard();

-- ---------------------------------------------------------------------
create or replace view pe.evaluation_scores with (security_invoker = on) as
select e.id as evaluation_id,
       round(sum(a.score * q.weight) / nullif(sum(q.weight) filter (where a.score is not null), 0), 2) as score,
       count(a.score) as answered,
       (select count(*) from pe.questions q2 where q2.is_active and pe.question_applies(q2, e)) as total
from pe.evaluations e
left join pe.answers a on a.evaluation_id = e.id
left join pe.questions q on q.id = a.question_id and q.is_active
group by e.id;

-- النتائج النهائية — HR فقط، ولا تشمل نتيجة الشخص نفسه
create function pe.hr_cycle_results(p_cycle uuid)
returns table (
  employee_id uuid, full_name text, employee_no text, job_title text, level pe.job_level,
  department_id uuid, department_name text, manager_id uuid, manager_name text,
  manager_eval_status text, manager_score numeric,
  hr_eval_status text, hr_score numeric,
  final_score numeric, rating text,
  as_manager_score numeric, as_manager_submitted int, as_manager_expected int)
language plpgsql stable security definer set search_path = pe, pg_temp as $$
declare v_me uuid := pe.uid();
begin
  if not pe.is_hr() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  return query
  with c as (select * from pe.cycles where id = p_cycle),
  s as (
    select e.id, e.type, e.evaluatee_id, e.status,
           (select round(sum(a.score * q.weight) / nullif(sum(q.weight), 0), 2)
              from pe.answers a join pe.questions q on q.id = a.question_id and q.is_active
             where a.evaluation_id = e.id and a.score is not null) as score
    from pe.evaluations e where e.cycle_id = p_cycle
  ),
  agg as (
    select s.evaluatee_id, s.type,
           round(avg(s.score) filter (where s.status = 'submitted'), 2) as score,
           count(*) filter (where s.status = 'submitted')::int as submitted,
           count(*)::int as started
    from s group by s.evaluatee_id, s.type
  )
  select u.id, u.full_name, u.employee_no, u.job_title, u.level,
         u.department_id, d.name, u.manager_id, m.full_name,
         case when am.submitted > 0 then 'submitted' when am.started > 0 then 'draft' else 'not_started' end,
         am.score,
         case when ah.submitted > 0 then 'submitted' when ah.started > 0 then 'draft' else 'not_started' end,
         ah.score,
         case when am.score is not null and ah.score is not null
              then round(am.score * c.manager_weight / 100 + ah.score * c.hr_weight / 100, 2) end,
         case when am.score is not null and ah.score is not null
              then pe.rating_for(round(am.score * c.manager_weight / 100 + ah.score * c.hr_weight / 100, 2)) end,
         ae.score, coalesce(ae.submitted, 0),
         (select count(*)::int from pe.users r where r.manager_id = u.id and r.is_active)
  from c
  cross join pe.users u
  left join pe.departments d on d.id = u.department_id
  left join pe.users m on m.id = u.manager_id
  left join agg am on am.evaluatee_id = u.id and am.type = 'manager_to_employee'
  left join agg ah on ah.evaluatee_id = u.id and ah.type = 'hr_to_employee'
  left join agg ae on ae.evaluatee_id = u.id and ae.type = 'employee_to_manager'
  where u.id <> v_me
    and (u.is_active or exists (select 1 from s where s.evaluatee_id = u.id))
  order by pe.level_rank(u.level) desc, d.name nulls last, u.full_name;
end $$;

-- إعادة فتح تقييم: ليس لتقييم مكتوب عن الشخص نفسه
create or replace function pe.hr_reopen_evaluation(p_evaluation uuid)
returns void language plpgsql security definer set search_path = pe, pg_temp as $$
declare e pe.evaluations;
begin
  if not pe.is_hr() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  select * into e from pe.evaluations where id = p_evaluation;
  if not found or e.evaluatee_id = pe.uid() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if not pe.cycle_is_open(e.cycle_id) then raise exception 'الدورة مغلقة، لا يمكن تعديل التقييم' using errcode = '55000'; end if;
  perform set_config('pe.allow_reopen', 'on', true);
  update pe.evaluations set status = 'draft', submitted_at = null where id = p_evaluation;
  perform set_config('pe.allow_reopen', '', true);
end $$;

-- كلمة مرور صاحب صلاحية البنود لا يعيّنها إلا صاحب نفس الصلاحية (حتى لا تُكتسب الصلاحية بالدخول بحسابه)
create or replace function pe.hr_set_password(p_user uuid, p_new text)
returns void language plpgsql security definer set search_path = pe, extensions, pg_temp as $$
begin
  if not pe.is_hr() then raise exception 'غير مصرح' using errcode = '42501'; end if;
  if exists (select 1 from pe.users where id = p_user and can_manage_criteria) and not pe.can_manage_criteria() then
    raise exception 'لا يمكنك تعيين كلمة مرور صاحب صلاحية البنود والأوزان' using errcode = '42501';
  end if;
  perform pe.check_password_strength(p_new);
  update pe.users set password_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 10)),
                      failed_logins = 0, locked_until = null
   where id = p_user;
  if not found then raise exception 'المستخدم غير موجود' using errcode = 'P0002'; end if;
  update pe.sessions set revoked_at = now() where user_id = p_user and revoked_at is null;
  perform pe.audit('password_reset', 'users', p_user::text, null);
end $$;

-- ---------------------------------------------------------------------
-- الصلاحيات
-- ---------------------------------------------------------------------
revoke all on all functions in schema pe from public;
revoke select, update on pe.users from pe_app;
grant select (id, email, full_name, level, is_hr, can_manage_criteria, department_id, manager_id, job_title, employee_no, is_active, created_at, updated_at)
  on pe.users to pe_app;
grant update (email, full_name, level, is_hr, can_manage_criteria, department_id, manager_id, job_title, employee_no, is_active) on pe.users to pe_app;
grant select on pe.evaluation_scores to pe_app;

grant execute on function
  pe.uid(), pe.is_hr(), pe.can_manage_criteria(), pe.my_manager_id(), pe.today(), pe.cycle_is_open(uuid),
  pe.can_evaluate(pe.eval_type, uuid, uuid), pe.rating_for(numeric), pe.setting_int(text, int), pe.level_rank(pe.job_level),
  pe.question_applies(pe.questions, pe.evaluations),
  pe.login(text, text, text), pe.touch_session(), pe.logout(), pe.change_my_password(text, text),
  pe.hr_create_user(text, text, pe.job_level, boolean, boolean, uuid, uuid, text, text, text), pe.hr_set_password(uuid, text),
  pe.hr_reopen_evaluation(uuid), pe.hr_cycle_results(uuid), pe.check_password_strength(text), pe.hash_token(text),
  pe.copy_cycle_questions(uuid, uuid), pe.log_export(jsonb)
to pe_app;

-- ---------------------------------------------------------------------
-- RLS (تحديث)
-- ---------------------------------------------------------------------
-- HR تشوف كل التقييمات ما عدا المكتوبة عنها هي
drop policy if exists evaluations_select on pe.evaluations;
create policy evaluations_select on pe.evaluations for select to pe_app using (
  evaluator_id = (select pe.uid()) or ((select pe.is_hr()) and evaluatee_id <> (select pe.uid()))
);
drop policy if exists answers_select on pe.answers;
create policy answers_select on pe.answers for select to pe_app using (
  exists (select 1 from pe.evaluations e where e.id = evaluation_id
          and (e.evaluator_id = (select pe.uid()) or ((select pe.is_hr()) and e.evaluatee_id <> (select pe.uid()))))
);

-- البنود: أي مستخدم يقرأ بنود المدير/الموظف، وبنود HR لمن عنده صلاحية HR.
-- التعديل لصاحب صلاحية البنود والأوزان فقط.
create policy questions_select on pe.questions for select to pe_app using (
  (select pe.uid()) is not null and (type <> 'hr_to_employee' or (select pe.is_hr()) or (select pe.can_manage_criteria()))
);
drop policy if exists questions_write on pe.questions;
create policy questions_write on pe.questions for all to pe_app
  using ((select pe.can_manage_criteria())) with check ((select pe.can_manage_criteria()));

drop policy if exists scale_write on pe.rating_scale;
create policy scale_write on pe.rating_scale for all to pe_app
  using ((select pe.can_manage_criteria())) with check ((select pe.can_manage_criteria()));

-- الدورات: HR (والأوزان محمية بالـ trigger)، وصاحب البنود يعدّل الأوزان
drop policy if exists cycles_write on pe.cycles;
drop policy if exists cycles_insert on pe.cycles;
drop policy if exists cycles_delete on pe.cycles;
drop policy if exists cycles_update on pe.cycles;
create policy cycles_insert on pe.cycles for insert to pe_app with check ((select pe.is_hr()));
create policy cycles_delete on pe.cycles for delete to pe_app using ((select pe.is_hr()));
create policy cycles_update on pe.cycles for update to pe_app
  using ((select pe.is_hr()) or (select pe.can_manage_criteria()))
  with check ((select pe.is_hr()) or (select pe.can_manage_criteria()));

-- سجل العمليات: HR لا ترى سجل تقييم مكتوب عنها هي (entity_id للتقييم والإجابات = معرّف التقييم).
-- security definer لأن RLS يخفي عنها هذه التقييمات أصلاً.
create or replace function pe.evaluation_is_about_me(p_eval text)
returns boolean language sql stable security definer set search_path = pe, pg_temp as $$
  select exists (select 1 from pe.evaluations e where e.id::text = p_eval and e.evaluatee_id = pe.uid())
$$;
grant execute on function pe.evaluation_is_about_me(text) to pe_app;
drop policy if exists audit_select on pe.audit_log;
create policy audit_select on pe.audit_log for select to pe_app using (
  (select pe.is_hr())
  and not (entity in ('evaluations', 'answers') and pe.evaluation_is_about_me(entity_id))
  and (entity <> 'evaluations' or (details ->> 'evaluatee_id') is distinct from (select pe.uid())::text)
);

insert into pe.schema_migrations (name) values ('003_levels.sql') on conflict do nothing;

-- ===== db/seed.sql =====
-- =====================================================================
-- بيانات تجريبية لاختبار الصلاحيات — لا تُشغَّل على بيئة الإنتاج
-- كلمة المرور لكل الحسابات: Demo@1234
-- يتطلب migrations حتى 003_levels.sql
-- =====================================================================

-- سلّم التقديرات (من ملف الإكسل)
insert into pe.rating_scale (min_score, label, description) values
  (96, 'استثنائي',        'تجاوز التوقعات، وأظهر كفاءة عالية ومبادرة وابتكارًا أسهما في تطوير العمل.'),
  (86, 'متميز',           'أنجز جميع المهام بجودة عالية، وأظهر مستوى أداء يفوق المتوقع.'),
  (76, 'جيد',             'أنجز المهام والمسؤوليات المطلوبة بالمستوى والجودة المتوقعة.'),
  (66, 'يحتاج إلى تحسين', 'حقق جزءًا من متطلبات العمل، مع وجود جوانب تستدعي التطوير والتحسين.'),
  (0,  'غير مرضٍ',        'لم يحقق مستوى الأداء المطلوب، مع وجود قصور واضح في تنفيذ المهام والمسؤوليات.')
on conflict (min_score) do nothing;

insert into pe.departments (id, name) values
  ('d0000000-0000-0000-0000-000000000001', 'الموارد البشرية'),
  ('d0000000-0000-0000-0000-000000000002', 'تقنية المعلومات'),
  ('d0000000-0000-0000-0000-000000000003', 'المبيعات'),
  ('d0000000-0000-0000-0000-000000000004', 'الإدارة التنفيذية')
on conflict do nothing;

-- الهيكل: رئيس تنفيذي ← مدراء إدارات ← مدير قسم ← موظفون
-- (يُضاف كل مستوى بعد مديره لأن قاعدة البيانات تتحقق أن المدير بمستوى أعلى)
insert into pe.users (id, email, full_name, level, is_hr, can_manage_criteria, department_id, manager_id, job_title, employee_no, password_hash) values
  ('b0000000-0000-0000-0000-000000000000', 'ceo@demo.local', 'عبدالرحمن السالم', 'ceo', false, false, 'd0000000-0000-0000-0000-000000000004', null, 'الرئيس التنفيذي', 'C-001', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10)))
on conflict do nothing;
insert into pe.users (id, email, full_name, level, is_hr, can_manage_criteria, department_id, manager_id, job_title, employee_no, password_hash) values
  ('b0000000-0000-0000-0000-000000000001', 'manager1@demo.local', 'خالد الشمري',  'director', false, false, 'd0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000000', 'مدير إدارة تقنية المعلومات', 'M-001', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('b0000000-0000-0000-0000-000000000002', 'manager2@demo.local', 'سارة العتيبي', 'director', false, false, 'd0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000000', 'مديرة إدارة المبيعات',      'M-002', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  -- HR: صلاحية تُعطى لموظف. نورة عندها صلاحية البنود والأوزان، وهند HR فقط
  ('a0000000-0000-0000-0000-000000000001', 'hr@demo.local',  'نورة القحطاني', 'employee', true, true,  'd0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000000', 'أخصائية موارد بشرية', 'HR-001', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('a0000000-0000-0000-0000-000000000002', 'hr2@demo.local', 'هند الغامدي',   'employee', true, false, 'd0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000000', 'موظفة موارد بشرية',   'HR-002', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10)))
on conflict do nothing;
insert into pe.users (id, email, full_name, level, is_hr, can_manage_criteria, department_id, manager_id, job_title, employee_no, password_hash) values
  ('b0000000-0000-0000-0000-000000000003', 'section1@demo.local', 'ياسر العنزي', 'section_manager', false, false, 'd0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'مدير قسم التطوير', 'S-001', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10)))
on conflict do nothing;
insert into pe.users (id, email, full_name, level, is_hr, can_manage_criteria, department_id, manager_id, job_title, employee_no, password_hash) values
  ('c0000000-0000-0000-0000-000000000001', 'emp1@demo.local', 'محمد الدوسري',     'employee', false, false, 'd0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000003', 'مطوّر برمجيات',  'E-101', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('c0000000-0000-0000-0000-000000000002', 'emp2@demo.local', 'ريم الحربي',       'employee', false, false, 'd0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000003', 'محللة أنظمة',    'E-102', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('c0000000-0000-0000-0000-000000000003', 'emp3@demo.local', 'عبدالله الزهراني', 'employee', false, false, 'd0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'مهندس دعم فني',  'E-103', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('c0000000-0000-0000-0000-000000000004', 'emp4@demo.local', 'لمى المطيري',      'employee', false, false, 'd0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000002', 'أخصائية مبيعات', 'E-201', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('c0000000-0000-0000-0000-000000000005', 'emp5@demo.local', 'فهد السبيعي',      'employee', false, false, 'd0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000002', 'مندوب مبيعات',   'E-202', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10)))
on conflict do nothing;

-- دورة مفتوحة (تغطي تاريخ اليوم) ودورة سابقة مغلقة
insert into pe.cycles (id, name, kind, start_date, end_date, status, manager_weight, hr_weight) values
  ('e0000000-0000-0000-0000-000000000001', 'التقييم السنوي ' || extract(year from pe.today())::int, 'annual',
     date_trunc('year', pe.today())::date, (date_trunc('year', pe.today()) + interval '1 year - 1 day')::date, 'open', 90, 10),
  ('e0000000-0000-0000-0000-000000000002', 'التقييم النصف سنوي (تجريبي — مغلق)', 'semiannual',
     date_trunc('year', pe.today())::date - interval '1 year', date_trunc('year', pe.today())::date - interval '6 months 1 day', 'closed', 90, 10)
on conflict do nothing;

-- الأسئلة: من ملف الإكسل (المدير 90% / HR 10%) + أسئلة افتراضية لتقييم الموظف لمديره
do $$
declare c uuid;
begin
  foreach c in array array['e0000000-0000-0000-0000-000000000001'::uuid, 'e0000000-0000-0000-0000-000000000002'::uuid] loop
    if exists (select 1 from pe.questions where cycle_id = c) then continue; end if;
    -- الدورة المغلقة: نفتحها مؤقتاً لإضافة الأسئلة
    update pe.cycles set status = 'draft' where id = c and status = 'closed';
    insert into pe.questions (cycle_id, type, text, weight, sort_order) values
      (c, 'manager_to_employee', 'جودة ودقة تنفيذ المهام والمسؤوليات', 15, 1),
      (c, 'manager_to_employee', 'الالتزام بإنجاز الأعمال ضمن المواعيد المحددة', 5, 2),
      (c, 'manager_to_employee', 'الإنتاجية وحجم الإنجاز مقارنة بالمهام المسندة', 5, 3),
      (c, 'manager_to_employee', 'المعرفة بالمهام والقدرة على تطبيقها', 15, 4),
      (c, 'manager_to_employee', 'حل المشكلات واتخاذ الإجراءات المناسبة', 20, 5),
      (c, 'manager_to_employee', 'المبادرة وتقديم أفكار تسهم في تطوير العمل', 10, 6),
      (c, 'manager_to_employee', 'التعاون والعمل بروح الفريق', 5, 7),
      (c, 'manager_to_employee', 'التواصل الفعال والتعامل المهني', 5, 8),
      (c, 'manager_to_employee', 'تحمل المسؤولية والمرونة في أداء المهام', 10, 9),
      (c, 'hr_to_employee', 'الالتزام بالحضور والانصراف وساعات العمل', 4, 1),
      (c, 'hr_to_employee', 'الانضباط الوظيفي وعدم وجود مخالفات أو جزاءات', 2.5, 2),
      (c, 'hr_to_employee', 'الالتزام بالإجراءات الإدارية ورفع الطلبات عبر الأنظمة المعتمدة', 3.5, 3),
      (c, 'employee_to_manager', 'وضوح التوجيهات وتحديد الأهداف والتوقعات', 20, 1),
      (c, 'employee_to_manager', 'الدعم والمساندة في إنجاز المهام وحل المشكلات', 20, 2),
      (c, 'employee_to_manager', 'التواصل الفعال والاستماع لآراء الفريق', 15, 3),
      (c, 'employee_to_manager', 'العدالة والموضوعية في التعامل وتوزيع المهام', 20, 4),
      (c, 'employee_to_manager', 'تقديم الملاحظات البنّاءة والتقدير على الإنجاز', 15, 5),
      (c, 'employee_to_manager', 'تطوير مهارات الفريق وإتاحة فرص التعلم', 10, 6);
    -- مثال على بند خاص بمستوى: يظهر فقط عند تقييم مدراء الأقسام
    insert into pe.questions (cycle_id, type, text, weight, sort_order, target_level) values
      (c, 'manager_to_employee', 'قيادة فريق القسم وتوزيع المهام ومتابعة الإنجاز', 10, 10, 'section_manager');
  end loop;
end $$;

-- تقييمات تجريبية في الدورة المفتوحة (لاختبار ما يراه كل مستوى)
create or replace function pe._seed_eval(c uuid, t pe.eval_type, ev uuid, ee uuid, scores numeric[], submit boolean, note text default null)
returns void language plpgsql as $$
declare v_id uuid; q record; i int := 1;
begin
  insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id, general_note) values (c, t, ev, ee, note) returning evaluations.id into v_id;
  for q in select qq.id from pe.questions qq, pe.evaluations e where e.id = v_id and qq.is_active and pe.question_applies(qq, e) order by qq.sort_order loop
    exit when i > array_length(scores, 1);
    insert into pe.answers (evaluation_id, question_id, score) values (v_id, q.id, scores[i]);
    i := i + 1;
  end loop;
  if submit then update pe.evaluations set status = 'submitted' where evaluations.id = v_id; end if;
end $$;

do $$
declare
  c uuid := 'e0000000-0000-0000-0000-000000000001';
  hr uuid := 'a0000000-0000-0000-0000-000000000001';
begin
  if exists (select 1 from pe.evaluations where cycle_id = c) then return; end if;
  -- مدير القسم ياسر قيّم محمد (مُرسل) وبدأ تقييم ريم (مسودة)
  perform pe._seed_eval(c, 'manager_to_employee', 'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000001', array[95,90,88,92,85,80,95,90,88], true, 'أداء ممتاز خلال العام');
  perform pe._seed_eval(c, 'manager_to_employee', 'b0000000-0000-0000-0000-000000000003', 'c0000000-0000-0000-0000-000000000002', array[80,80,80], false);
  -- مدير الإدارة خالد قيّم مدير القسم ياسر (مُرسل — فيه بند خاص بمدراء الأقسام)
  perform pe._seed_eval(c, 'manager_to_employee', 'b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000003', array[90,90,90,90,90,90,90,90,90,85], true);
  -- مديرة الإدارة سارة قيّمت لمى (مُرسل)
  perform pe._seed_eval(c, 'manager_to_employee', 'b0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000004', array[78,78,78,78,78,78,78,78,78], true);
  -- HR قيّمت محمد ولمى وياسر (مُرسل)
  perform pe._seed_eval(c, 'hr_to_employee', hr, 'c0000000-0000-0000-0000-000000000001', array[100,100,100], true);
  perform pe._seed_eval(c, 'hr_to_employee', hr, 'c0000000-0000-0000-0000-000000000004', array[70,70,70], true);
  perform pe._seed_eval(c, 'hr_to_employee', hr, 'b0000000-0000-0000-0000-000000000003', array[95,90,90], true);
  -- تقييم الموظفين لمدرائهم (مُرسل)
  perform pe._seed_eval(c, 'employee_to_manager', 'c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000003', array[85,85,85,85,85,85], true);
  perform pe._seed_eval(c, 'employee_to_manager', 'c0000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000002', array[92,92,92,92,92,92], true);
  perform pe._seed_eval(c, 'employee_to_manager', 'b0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000001', array[80,80,80,80,80,80], true);
end $$;
drop function pe._seed_eval(uuid, pe.eval_type, uuid, uuid, numeric[], boolean, text);

update pe.cycles set status = 'closed' where id = 'e0000000-0000-0000-0000-000000000002';
-- سجل العمليات يبدأ نظيفاً بعد البيانات التجريبية
delete from pe.audit_log;
