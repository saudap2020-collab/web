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
