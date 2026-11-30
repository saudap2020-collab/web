import type { Metadata } from "next";
import { Ban } from "lucide-react";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { SignOutButton } from "@/components/sign-out-button";

export const metadata: Metadata = { title: "الحساب معطّل" };

export default function DisabledPage() {
  return (
    <Card>
      <CardHeader className="justify-items-center text-center">
        <Ban className="size-10 text-destructive" />
        <CardTitle className="text-xl">الحساب معطّل</CardTitle>
        <CardDescription>تم تعطيل حسابك أو رفضه. إذا تعتقد إن فيه خطأ تواصل مع المدير.</CardDescription>
      </CardHeader>
      <CardFooter className="justify-center">
        <SignOutButton variant="outline" />
      </CardFooter>
    </Card>
  );
}
