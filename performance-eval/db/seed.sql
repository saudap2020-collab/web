-- =====================================================================
-- بيانات تجريبية لاختبار الصلاحيات — لا تُشغَّل على بيئة الإنتاج
-- كلمة المرور لكل الحسابات: Demo@1234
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
  ('d0000000-0000-0000-0000-000000000003', 'المبيعات')
on conflict do nothing;

-- المدراء أولاً (لأن الموظفين يرتبطون بهم)
insert into pe.users (id, email, full_name, role, department_id, manager_id, job_title, employee_no, password_hash) values
  ('a0000000-0000-0000-0000-000000000001', 'hr@demo.local',       'نورة القحطاني',  'hr',      'd0000000-0000-0000-0000-000000000001', null, 'أخصائية موارد بشرية', 'HR-001', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('b0000000-0000-0000-0000-000000000001', 'manager1@demo.local', 'خالد الشمري',    'manager', 'd0000000-0000-0000-0000-000000000002', null, 'مدير تقنية المعلومات', 'M-001', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('b0000000-0000-0000-0000-000000000002', 'manager2@demo.local', 'سارة العتيبي',   'manager', 'd0000000-0000-0000-0000-000000000003', null, 'مديرة المبيعات',       'M-002', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10)))
on conflict do nothing;

insert into pe.users (id, email, full_name, role, department_id, manager_id, job_title, employee_no, password_hash) values
  ('c0000000-0000-0000-0000-000000000001', 'emp1@demo.local', 'محمد الدوسري',   'employee', 'd0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'مطوّر برمجيات',     'E-101', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('c0000000-0000-0000-0000-000000000002', 'emp2@demo.local', 'ريم الحربي',     'employee', 'd0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'محللة أنظمة',       'E-102', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('c0000000-0000-0000-0000-000000000003', 'emp3@demo.local', 'عبدالله الزهراني', 'employee', 'd0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'مهندس دعم فني',    'E-103', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('c0000000-0000-0000-0000-000000000004', 'emp4@demo.local', 'لمى المطيري',    'employee', 'd0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000002', 'أخصائية مبيعات',    'E-201', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10))),
  ('c0000000-0000-0000-0000-000000000005', 'emp5@demo.local', 'فهد السبيعي',    'employee', 'd0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000002', 'مندوب مبيعات',      'E-202', extensions.crypt('Demo@1234', extensions.gen_salt('bf', 10)))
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
  end loop;
end $$;

-- تقييمات تجريبية في الدورة المفتوحة (لاختبار ما يراه كل دور)
do $$
declare
  c   uuid := 'e0000000-0000-0000-0000-000000000001';
  ev  uuid;
  i   int;
  q   record;
  sc  numeric[];
begin
  if exists (select 1 from pe.evaluations where cycle_id = c) then return; end if;

  -- خالد (مدير) قيّم محمد — مُرسل
  insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id, general_note)
  values (c, 'manager_to_employee', 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001', 'أداء ممتاز خلال العام')
  returning id into ev;
  sc := array[95, 90, 88, 92, 85, 80, 95, 90, 88]; i := 1;
  for q in select id from pe.questions where cycle_id = c and type = 'manager_to_employee' order by sort_order loop
    insert into pe.answers (evaluation_id, question_id, score, note) values (ev, q.id, sc[i], case when i = 5 then 'يحتاج تعمق أكثر في تحليل المشكلات' end);
    i := i + 1;
  end loop;
  update pe.evaluations set status = 'submitted' where id = ev;

  -- خالد بدأ تقييم ريم — مسودة
  insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id)
  values (c, 'manager_to_employee', 'b0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000002')
  returning id into ev;
  insert into pe.answers (evaluation_id, question_id, score)
  select ev, id, 80 from pe.questions where cycle_id = c and type = 'manager_to_employee' order by sort_order limit 3;

  -- سارة (مديرة) قيّمت لمى — مُرسل
  insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id)
  values (c, 'manager_to_employee', 'b0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000004')
  returning id into ev;
  insert into pe.answers (evaluation_id, question_id, score)
  select ev, id, 78 from pe.questions where cycle_id = c and type = 'manager_to_employee';
  update pe.evaluations set status = 'submitted' where id = ev;

  -- HR قيّمت محمد ولمى — مُرسل
  foreach ev in array array['c0000000-0000-0000-0000-000000000001'::uuid, 'c0000000-0000-0000-0000-000000000004'::uuid] loop
    declare e2 uuid;
    begin
      insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id)
      values (c, 'hr_to_employee', 'a0000000-0000-0000-0000-000000000001', ev) returning id into e2;
      insert into pe.answers (evaluation_id, question_id, score)
      select e2, id, case when ev = 'c0000000-0000-0000-0000-000000000001' then 100 else 70 end
        from pe.questions where cycle_id = c and type = 'hr_to_employee';
      update pe.evaluations set status = 'submitted' where id = e2;
    end;
  end loop;

  -- محمد (موظف) قيّم مديره خالد — مُرسل
  insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id)
  values (c, 'employee_to_manager', 'c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001')
  returning id into ev;
  insert into pe.answers (evaluation_id, question_id, score)
  select ev, id, 85 from pe.questions where cycle_id = c and type = 'employee_to_manager';
  update pe.evaluations set status = 'submitted' where id = ev;

  -- لمى (موظفة) قيّمت مديرتها سارة — مُرسل
  insert into pe.evaluations (cycle_id, type, evaluator_id, evaluatee_id)
  values (c, 'employee_to_manager', 'c0000000-0000-0000-0000-000000000004', 'b0000000-0000-0000-0000-000000000002')
  returning id into ev;
  insert into pe.answers (evaluation_id, question_id, score)
  select ev, id, 92 from pe.questions where cycle_id = c and type = 'employee_to_manager';
  update pe.evaluations set status = 'submitted' where id = ev;
end $$;

update pe.cycles set status = 'closed' where id = 'e0000000-0000-0000-0000-000000000002';
-- سجل العمليات يبدأ نظيفاً بعد البيانات التجريبية
delete from pe.audit_log;
