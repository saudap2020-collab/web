"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormMessage } from "@/components/form-message";
import { UserAvatar } from "@/components/user-avatar";
import { createClient } from "@/lib/supabase/client";

export function ProfileForm({ me }: { me: { id: string; full_name: string; avatar_url: string | null; email: string | null } }) {
  const router = useRouter();
  const [name, setName] = useState(me.full_name);
  const [avatar, setAvatar] = useState(me.avatar_url ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const fullName = name.trim();
    const url = avatar.trim();
    if (!fullName) return setError("الاسم مطلوب");
    if (url && !/^https:\/\//i.test(url)) return setError("رابط الصورة لازم يبدأ بـ https://");
    setSaving(true);
    setError(null);
    // RLS: يسمح للمستخدم بتعديل صفه فقط، والـ trigger يمنع تعديل الدور والحالة
    const { error } = await createClient()
      .from("profiles")
      .update({ full_name: fullName, avatar_url: url || null })
      .eq("id", me.id);
    setSaving(false);
    if (error) return setError(error.message);
    toast.success("تم حفظ ملفك");
    router.refresh();
  }

  return (
    <Card className="max-w-xl">
      <form onSubmit={onSubmit}>
        <CardContent className="grid gap-5">
          <div className="flex items-center gap-4">
            <UserAvatar id={me.id} name={name || "؟"} url={avatar || null} size="lg" />
            <div className="grid">
              <span className="font-semibold">{name || "—"}</span>
              <span dir="ltr" className="text-end text-sm text-muted-foreground">
                {me.email}
              </span>
            </div>
          </div>
          <FormMessage>{error}</FormMessage>
          <div className="grid gap-2">
            <Label htmlFor="full_name">الاسم</Label>
            <Input id="full_name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="avatar_url">رابط الصورة الرمزية (اختياري)</Label>
            <Input
              id="avatar_url"
              dir="ltr"
              value={avatar}
              onChange={(e) => setAvatar(e.target.value)}
              placeholder="https://…"
              maxLength={1000}
            />
          </div>
        </CardContent>
        <CardFooter className="mt-6 gap-3">
          <Button type="submit" disabled={saving}>
            {saving && <Loader2 className="animate-spin" />}
            حفظ
          </Button>
          <Button asChild variant="ghost">
            <Link href="/reset-password">تغيير كلمة المرور</Link>
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
