# حاضر — إدارة فريق العمل عن بُعد

تطبيق ويب يبيّن حالة كل موظف لحظياً (متاح، في اجتماع، لا تزعج، بعيد، غير متصل)، ويحسب ساعات العمل الفعلية، وفيه تسجيل حسابات وإدارة مستخدمين بموافقة المدير.

- **Next.js 15** (App Router) + TypeScript
- **Tailwind CSS 4 + shadcn/ui** — واجهة عربية بالكامل RTL
- **Supabase**: Auth + Postgres (RLS) + Realtime Presence + pg_cron
- يشتغل على **Vercel** بدون أي WebSocket server خاص
- المنطقة الزمنية الافتراضية: `Asia/Riyadh` (الأسبوع يبدأ الأحد)

---

## المحتويات

1. [المميزات](#المميزات)
2. [إنشاء مشروع Supabase](#1-إنشاء-مشروع-supabase)
3. [تشغيل الـ migrations](#2-تشغيل-الـ-migrations)
4. [تفعيل pg_cron (الإغلاق التلقائي)](#3-تفعيل-pg_cron-الإغلاق-التلقائي)
5. [إعداد Auth والإيميلات](#4-إعداد-auth-والإيميلات)
6. [التشغيل محلياً](#5-التشغيل-محلياً)
7. [الرفع على Vercel](#6-الرفع-على-vercel)
8. [الاختبارات](#7-الاختبارات)
9. [كيف يشتغل النظام](#كيف-يشتغل-النظام)

---

## المميزات

| الجزء | التفاصيل |
|---|---|
| الحسابات | تسجيل، دخول، نسيت كلمة المرور، خروج. أي حساب جديد «بانتظار الموافقة». **أول مستخدم يصير أدمن تلقائياً.** |
| الحماية | Middleware يحمي كل الصفحات ما عدا الدخول والتسجيل. صفحات الأدمن محمية على السيرفر (middleware + layout + كل Server Action) وفي قاعدة البيانات (RLS). |
| إدارة المستخدمين `/admin/users` | موافقة/رفض، دعوة بالإيميل، تعديل الاسم والدور، تعطيل/إعادة تفعيل، حذف مع تأكيد. |
| الحضور اللحظي `/dashboard` | قناة Realtime Presence وحدة اسمها `office`، كروت للفريق، فلتر بالحالة، بحث بالاسم. |
| كشف الخمول | 5 دقائق بدون حركة ← «بعيد»، ويرجع «متاح» مع أول حركة. |
| الساعات | بدء/إنهاء الدوام مع عداد، فترات الحالات، heartbeat كل 60 ثانية، إغلاق تلقائي بعد 15 دقيقة انقطاع. |
| `/me/hours` | ساعات اليوم والأسبوع والشهر + جدول الجلسات. |
| `/admin/reports` | فلتر بالتاريخ والموظف، الإجمالي والصافي والخمول، رسم بياني يومي، تصدير CSV، تعديل الجلسات مع تسجيل مين عدّل ومتى. |
| الخصوصية `/privacy` | صفحة «وش اللي نتابعه» توضح بالضبط وش يتسجل. |

---

## 1) إنشاء مشروع Supabase

1. ادخل [supabase.com](https://supabase.com) ← **New project**.
2. اختر منطقة قريبة (مثلاً `Frankfurt` أو `Mumbai`) واحفظ كلمة مرور قاعدة البيانات.
3. من **Project Settings ← API** انسخ:
   - `Project URL` ← `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` / `publishable` key ← `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` / `secret` key ← `SUPABASE_SERVICE_ROLE_KEY` (**سرّي — لا يوصل للمتصفح أبداً**)

---

## 2) تشغيل الـ migrations

الملفات في `supabase/migrations` (تُشغَّل بالترتيب):

| الملف | المحتوى |
|---|---|
| `20261130000001_schema.sql` | الأنواع والجداول (`profiles`, `work_sessions`, `status_periods`) والفهارس |
| `20261130000002_functions_and_triggers.sql` | Trigger إنشاء الـ profile (أول مستخدم أدمن)، حماية الأعمدة الحساسة، `team_directory`، دوال الجلسات RPC، تعديل الأدمن وسجل التعديلات |
| `20261130000003_rls.sql` | سياسات Row Level Security + سياسات قناة Realtime الخاصة `office` |
| `20261130000004_pg_cron.sql` | تفعيل pg_cron وجدولة الإغلاق التلقائي كل 5 دقائق |

### الطريقة أ: Supabase CLI (موصى بها)

```bash
npx supabase login
npx supabase link --project-ref <PROJECT_REF>
npx supabase db push
```

### الطريقة ب: SQL Editor

افتح **SQL Editor** في لوحة Supabase، والصق محتوى كل ملف بالترتيب وشغّله.

---

## 3) تفعيل pg_cron (الإغلاق التلقائي)

الملف `20261130000004_pg_cron.sql` يفعّل الإضافة ويجدول المهمة تلقائياً:

```sql
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('close-stale-work-sessions', '*/5 * * * *',
  $$ select public.close_stale_sessions(); $$);
```

- إذا فشل سطر `create extension`: فعّل **pg_cron** من **Database ← Extensions** ثم شغّل الملف مرة ثانية.
- للتأكد: **Integrations ← Cron** أو:
  ```sql
  select * from cron.job;
  select * from cron.job_run_details order by start_time desc limit 5;
  ```

### بديل: Vercel Cron

إذا ما تبي pg_cron، احذف المهمة (`select cron.unschedule('close-stale-work-sessions');`) واعتمد على Vercel Cron:
الملف `vercel.json` يستدعي `/api/cron/close-sessions` كل 5 دقائق، والمسار يتحقق من `CRON_SECRET`.

> ملف `vercel.json` مضبوط على **مرة يومياً** (احتياط فقط) لأن خطة Hobby ترفض أي جدول أكثر من مرة باليوم ويفشل البناء. لو عندك Pro وتبيه بدل pg_cron غيّره إلى `*/5 * * * *`.
>
> ⚠️ خطة Vercel المجانية (Hobby) تسمح بتشغيل الـ Cron **مرة يومياً فقط**. للإغلاق كل 5 دقائق استخدم pg_cron (متاح في كل خطط Supabase) أو خطة Vercel Pro.
> وجود الاثنين معاً ما يضر: الدالة آمنة للتكرار.

---

## 4) إعداد Auth والإيميلات

في لوحة Supabase ← **Authentication**:

1. **URL Configuration**
   - **Site URL**: رابط موقعك، مثلاً `https://hadir.vercel.app`
   - **Redirect URLs**: أضف `https://hadir.vercel.app/**` و `http://localhost:3000/**`
2. **Sign In / Providers ← Email**: خلّه مفعّل. «Confirm email» اختياري:
   - مفعّل: الموظف يأكد إيميله أولاً ثم ينتظر موافقة المدير.
   - غير مفعّل: يدخل مباشرة لصفحة «بانتظار الموافقة».
3. **SMTP** (مهم للإنتاج): خدمة الإيميل الافتراضية في Supabase محدودة جداً (بضع رسائل بالساعة). اربط SMTP خاص (Resend, Postmark, SES…) من **Authentication ← Emails ← SMTP Settings** حتى توصل الدعوات وروابط استعادة كلمة المرور.
4. **(اختياري، موصى به) قوالب الإيميل بصيغة token_hash** — تخلي الروابط تشتغل حتى لو انفتحت في متصفح أو جهاز ثاني:
   - Invite user:
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/reset-password`
   - Reset password:
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password`
   - Confirm signup:
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/dashboard`

   القوالب الافتراضية تشتغل بدون تعديل (عبر `/auth/callback`)، لكن رابط استعادة كلمة المرور الافتراضي لازم ينفتح بنفس المتصفح اللي طلبه.

---

## 5) التشغيل محلياً

المتطلبات: Node.js 20+، و Docker إذا تبي Supabase محلي.

```bash
cd team-presence
npm install
cp .env.example .env.local      # واملأ القيم
npm run dev                     # http://localhost:3000
```

### مع Supabase محلي (بدون حساب سحابي)

```bash
npx supabase start              # يشغّل Postgres + Auth + Realtime + Mailpit ويطبّق الـ migrations
npx supabase status             # يعرض المفاتيح المحلية — انسخها لـ .env.local
```

- `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`
- الإيميلات المحلية (دعوات، استعادة كلمة المرور) تظهر في Mailpit: http://127.0.0.1:54324
- لإعادة بناء القاعدة من الصفر: `npx supabase db reset`

> أول حساب تسجّله يصير المدير. سجّل الثاني من متصفح خاص (Incognito) وجرّب الموافقة وتغيير الحالات بين المتصفحين.

---

## 6) الرفع على Vercel

1. ارفع المستودع على GitHub.
2. في Vercel: **Add New ← Project** واختر المستودع.
3. **Root Directory**: `team-presence` (المشروع داخل هذا المجلد).
4. **Environment Variables** — أضف كل متغيرات `.env.example`:

   | المتغير | ملاحظات |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | |
   | `SUPABASE_SERVICE_ROLE_KEY` | **بدون** `NEXT_PUBLIC_` |
   | `NEXT_PUBLIC_SITE_URL` | رابط الموقع النهائي (للدعوات) |
   | `NEXT_PUBLIC_APP_TIMEZONE` | `Asia/Riyadh` |
   | `CRON_SECRET` | فقط إذا تستخدم Vercel Cron |

5. إذا الكود في فرع غير `main`: **Settings ← Environments ← Production ← Branch Tracking** واكتب اسم الفرع، وتأكد إن **Framework Preset = Next.js**.
6. **Deploy**، ثم حدّث **Site URL** و **Redirect URLs** في Supabase برابط Vercel.

---

## 7) الاختبارات

```bash
npm test          # اختبارات المنطق: حساب الساعات، ترتيب أولوية الحالات، المناطق الزمنية
npm run test:db   # تكامل قاعدة البيانات: الـ trigger، RLS، دوال الجلسات، الإغلاق التلقائي، pg_cron
npm run test:e2e  # متصفحين حقيقيين (Playwright): تسجيل، موافقة، حضور لحظي، خمول، ساعات، إغلاق تلقائي، دعوة، تعطيل، حذف…
```

> ⚠️ `test:db` و `test:e2e` **يمسحون كل المستخدمين** — شغّلهم على Supabase المحلي فقط.
> لـ `test:e2e`: ابنِ وشغّل التطبيق بإعدادات اختبار تسرّع الخمول (`NEXT_PUBLIC_IDLE_TIMEOUT_SECONDS=20`, `NEXT_PUBLIC_HEARTBEAT_SECONDS=10`) ثم `npm run build && npm start`، وفي نافذة ثانية `npm run test:e2e`.

---

## كيف يشتغل النظام

### الحالات وأولويتها

| الحالة | اللون | المصدر |
|---|---|---|
| لا تزعج | 🔴 أحمر مع علامة ⊖ | يدوي — يغلب أي شيء |
| في اجتماع | 🔴 أحمر | يدوي |
| برجع بعد شوي | 🟡 أصفر مع ساعة | يدوي (يُحسب وقت بعيد) |
| بعيد | 🟡 أصفر | تلقائي: 5 دقائق بدون حركة |
| متاح | 🟢 أخضر | تلقائي |
| غير متصل | ⚪ رمادي | تلقائي: التبويب مقفل أو النت مقطوع (يخرج من قناة الحضور) |

الترتيب: **لا تزعج ← في اجتماع ← بعيد ← متاح ← غير متصل** (`computeStatus` في `src/lib/presence.ts`).

### Presence

- قناة واحدة اسمها `office` بإعداد `private: true`، ومحمية بسياسات RLS على `realtime.messages` (المستخدم النشط فقط يقدر يسمع ويرسل).
- كل تبويب يرسل `{ status, message, since }`، **فقط إذا تغيّرت فعلاً**.
- Supabase Realtime يسمح بـ **5 تحديثات presence لكل 30 ثانية لكل عميل**، وتجاوزها يفصل العميل. التطبيق يلتزم بـ 4 ويؤجل الباقي ويرسل آخر حالة فقط — فلو غيّرت حالتك بسرعة كثير، ممكن تتأخر عند زملائك حتى 30 ثانية.
- لو فتح الموظف أكثر من تبويب، يُعرض «الأكثر حضوراً» (أي تبويب نشط = متاح). الحالة اليدوية تتزامن بين التبويبات.
- كشف الخمول يسمع لأحداث الماوس والكيبورد واللمس **ويعرف بس هل فيه حركة أو لا** — ما يحفظ مكان الماوس ولا أي زر. حركات الماوس «الوهمية» اللي يطلقها المتصفح لما تتغير الصفحة تحت مؤشر ثابت (بدون إزاحة) يتم تجاهلها.

### ساعات العمل

```
الساعات الفعلية = وقت الجلسة − (فترات «بعيد» + «برجع بعد شوي»)
```

- كل الكتابة من الموظف تمر عبر دوال Postgres (`start_work_session`, `end_work_session`, `heartbeat`, `set_session_status`) بوقت السيرفر `now()`، فما يقدر أحد يزوّر أوقاته من المتصفح. الموظف يقرأ جلساته فقط، والأدمن يقرأ ويعدّل الكل.
- **Heartbeat** كل 60 ثانية يحدّث `last_heartbeat` و«آخر ظهور».
- **الإغلاق التلقائي**: إذا انقطع الـ heartbeat أكثر من 15 دقيقة، `close_stale_sessions()` تقفل الجلسة **عند آخر heartbeat** وتسجل `ended_reason = auto_closed`. تُستدعى من pg_cron كل 5 دقائق، ومن Vercel Cron، وأيضاً فوراً لو رجع المتصفح بعد انقطاع (فما «تنحيا» جلسة ميتة).
- الجلسة اللي تعدّي منتصف الليل تنقسم ساعاتها على اليومين بتوقيت الرياض.
- **تعديل الأدمن** (`admin_edit_session`): يحدّث الأوقات، يقص فترات الحالات على الحدود الجديدة، ويسجل `edited_by` و `edited_at` و `ended_reason = admin_edit`، مع سجل كامل في `session_edit_log`.

### الأمان

| الطبقة | كيف |
|---|---|
| Middleware | يحمي كل الصفحات، يحوّل المعلّق لـ `/pending` والمعطّل لـ `/disabled`، ويمنع غير الأدمن من `/admin/*` |
| السيرفر | `app/(app)/admin/layout.tsx` يتحقق بنفسه، وكل Server Action يبدأ بـ `assertAdmin()` |
| Service role | فقط في `src/lib/supabase/admin.ts` المحمي بـ `import "server-only"` — أي محاولة استيراده في كود المتصفح تفشل وقت البناء |
| قاعدة البيانات | RLS على كل الجداول؛ trigger يمنع الموظف من تغيير دوره أو حالته؛ ما يمكن إزالة آخر مدير نشط |
| تعطيل الحساب | يغيّر الحالة + يحظر المستخدم في Supabase Auth (ما يقدر يدخل ولا يجدد التوكن) + يقفل جلسته المفتوحة |
| CSV | حماية من حقن الصيغ في Excel |

### هيكل المشروع

```
team-presence/
├── supabase/
│   ├── config.jsonc                 # إعداد Supabase المحلي
│   └── migrations/                  # SQL
├── src/
│   ├── middleware.ts
│   ├── app/
│   │   ├── (auth)/                  # login, signup, forgot-password, reset-password, pending, disabled
│   │   ├── (app)/                   # dashboard, me/hours, me/profile, admin/users, admin/reports
│   │   ├── auth/                    # callback, confirm, signout
│   │   ├── privacy/                 # «وش اللي نتابعه»
│   │   └── api/cron/close-sessions/ # Vercel Cron
│   ├── components/
│   │   ├── providers/               # PresenceProvider, WorkSessionProvider
│   │   └── ui/                      # shadcn/ui
│   └── lib/                         # presence, hours, time, supabase clients, auth
├── tests/                           # db.integration.mjs, e2e.mjs
├── .env.example
└── vercel.json
```
