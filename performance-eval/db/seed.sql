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
