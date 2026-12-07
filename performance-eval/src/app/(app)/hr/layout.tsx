import { forbidden } from "next/navigation";
import { currentUser } from "@/lib/session";

// كل صفحات /hr للموارد البشرية فقط (والصلاحية مطبقة أيضاً في قاعدة البيانات)
export default async function HrLayout({ children }: { children: React.ReactNode }) {
  const me = await currentUser();
  if (me.role !== "hr") forbidden();
  return children;
}
