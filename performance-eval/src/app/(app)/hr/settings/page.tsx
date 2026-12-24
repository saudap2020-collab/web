import type { Metadata } from "next";
import { pageQuery } from "@/lib/session";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "الإعدادات" };

export default async function SettingsPage() {
  const d = await pageQuery(async (_db, me) => ({ idle: me.idle_minutes }), "hr");
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-2xl font-bold">الإعدادات</h1>
      <SettingsForm idle={d.idle} />
      <p className="text-sm text-muted-foreground">سلّم التقديرات والبنود والأوزان في صفحة «البنود والأوزان» (لصاحب الصلاحية فقط).</p>
    </div>
  );
}
