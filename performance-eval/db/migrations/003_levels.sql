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
