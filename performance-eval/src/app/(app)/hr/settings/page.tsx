import type { Metadata } from "next";
import { pageQuery } from "@/lib/session";
import { getScale } from "@/lib/queries";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "الإعدادات" };

export default async function SettingsPage() {
  const d = await pageQuery(async (db, me) => ({ scale: await getScale(db), idle: me.idle_minutes }), ["hr"]);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-2xl font-bold">الإعدادات</h1>
      <SettingsForm scale={d.scale} idle={d.idle} />
    </div>
  );
}
