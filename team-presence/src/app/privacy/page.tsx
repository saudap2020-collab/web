import type { Metadata } from "next";
import Link from "next/link";
import { Check, X, ArrowRight } from "lucide-react";
import { Brand } from "@/components/brand";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata: Metadata = { title: "وش اللي نتابعه" };

const TRACKED: { title: string; detail: string }[] = [
  {
    title: "حالتك الحالية",
    detail:
      "متاح، في اجتماع، لا تزعج، برجع بعد شوي، بعيد، أو غير متصل — مع رسالة الحالة إذا كتبتها. تظهر لزملائك لحظياً ولا تُحفظ إلا داخل جلسة العمل.",
  },
  {
    title: "هل فيه حركة أو لا",
    detail:
      "المتصفح يعرف بس إن الماوس أو الكيبورد أو اللمس تحرك (نعم/لا) عشان يحوّلك لـ «بعيد» بعد 5 دقائق بدون حركة. إذا فعّلت «احسب الحركة في أي برنامج» (Chrome / Edge)، المتصفح يعطينا نفس المعلومة على مستوى الجهاز كامل: نشط أو خامل، والشاشة مقفلة أو لا — بدون اسم البرنامج ولا مكان الماوس. ما نعرف أي زر انضغط، وما ينرسل أي شيء من هذا للسيرفر — بس الحالة النهائية.",
  },
  {
    title: "جلسات العمل",
    detail: "وقت بداية الدوام ونهايته، وسبب الإغلاق (يدوي، تلقائي، أو تعديل من المدير ومين عدّل ومتى).",
  },
  {
    title: "فترات الحالة داخل الدوام",
    detail:
      "متى تغيّرت حالتك أثناء الدوام (مثلاً: من 10:00 إلى 10:20 بعيد). تُستخدم لحساب الساعات الفعلية = وقت الجلسة ناقص فترات «بعيد» و«برجع بعد شوي».",
  },
  {
    title: "نبضة الاتصال (heartbeat)",
    detail:
      "كل 60 ثانية يرسل المتصفح «أنا موجود» ويتحدّث وقت آخر ظهور. إذا انقطعت النبضة أكثر من 15 دقيقة تنقفل الجلسة تلقائياً عند آخر نبضة.",
  },
  { title: "بيانات الحساب", detail: "الاسم، الإيميل، الصورة الرمزية (اختيارية)، الدور، وتاريخ التسجيل." },
];

const NOT_TRACKED = [
  "تسجيل الشاشة أو لقطات الشاشة",
  "ضغطات الكيبورد أو أي نص تكتبه خارج النماذج",
  "حركة الماوس أو مكانه أو النقرات",
  "المواقع أو التطبيقات أو التبويبات اللي تفتحها",
  "الموقع الجغرافي أو عنوان IP في التقارير",
  "الكاميرا أو المايكروفون",
];

export default function PrivacyPage() {
  return (
    <div className="min-h-dvh bg-gradient-to-b from-accent/50 to-background">
      <div className="mx-auto max-w-3xl px-4 py-8">
        <div className="mb-8 flex items-center justify-between">
          <Brand />
          <Link href="/dashboard" className="flex items-center gap-1 text-sm text-primary hover:underline">
            <ArrowRight className="size-4" /> رجوع
          </Link>
        </div>
        <h1 className="mb-2 text-3xl font-bold">وش اللي نتابعه عنك؟</h1>
        <p className="mb-8 text-muted-foreground">
          نبي نكون واضحين: هذا النظام يبيّن لفريقك إذا أنت متاح، ويحسب ساعات دوامك. بس كذا. هذي القائمة الكاملة لكل شيء
          يتسجل عنك.
        </p>

        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <Check className="size-5" /> اللي يتسجل
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-4">
              {TRACKED.map((t) => (
                <li key={t.title} className="flex gap-3">
                  <Check className="mt-1 size-4 shrink-0 text-emerald-600" />
                  <div>
                    <div className="font-medium">{t.title}</div>
                    <p className="text-sm text-muted-foreground">{t.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-red-700 dark:text-red-400">
              <X className="size-5" /> اللي ما يتسجل أبداً
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 sm:grid-cols-2">
              {NOT_TRACKED.map((t) => (
                <li key={t} className="flex items-center gap-2 text-sm">
                  <X className="size-4 shrink-0 text-red-600" />
                  {t}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>مين يشوف وش؟</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm text-muted-foreground">
            <p>
              <strong className="text-foreground">زملاؤك:</strong> اسمك وصورتك وحالتك الحالية ورسالتك وآخر ظهور. ما يشوفون
              ساعاتك ولا إيميلك.
            </p>
            <p>
              <strong className="text-foreground">أنت:</strong> كل جلساتك وساعاتك في صفحة «ساعاتي».
            </p>
            <p>
              <strong className="text-foreground">المدير:</strong> ساعات وجلسات كل الفريق، ويقدر يعدّل جلسة (ويتسجل التعديل
              باسمه).
            </p>
            <p>الحماية مطبّقة في قاعدة البيانات نفسها (Row Level Security)، مو بس بإخفاء الأزرار.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
