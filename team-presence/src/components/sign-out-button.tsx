import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";

/** نموذج POST عادي: يشتغل حتى بدون JavaScript ويغلق قناة الحضور مع تحميل الصفحة */
export function SignOutButton({ variant = "ghost" }: { variant?: "ghost" | "outline" }) {
  return (
    <form action="/auth/signout" method="post">
      <Button type="submit" variant={variant}>
        <LogOut />
        تسجيل الخروج
      </Button>
    </form>
  );
}
