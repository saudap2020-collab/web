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
