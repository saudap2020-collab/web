import type { Metadata } from "next";
import { Hourglass } from "lucide-react";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { SignOutButton } from "@/components/sign-out-button";

export const metadata: Metadata = { title: "بانتظار الموافقة" };

export default function PendingPage() {
  return (
    <Card>
      <CardHeader className="justify-items-center text-center">
        <Hourglass className="size-10 text-amber-500" />
        <CardTitle className="text-xl">حسابك بانتظار الموافقة</CardTitle>
        <CardDescription>
          سجّلت بنجاح ✅ — المدير لازم يوافق على حسابك قبل ما تقدر تدخل للوحة الفريق. جرّب تحدّث الصفحة بعد الموافقة.
        </CardDescription>
      </CardHeader>
      <CardFooter className="justify-center">
        <SignOutButton variant="outline" />
      </CardFooter>
    </Card>
  );
}
