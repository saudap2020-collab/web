import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { requireAdminPage } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";
import { InviteUserButton } from "./invite-user-button";
import { UsersTable } from "./users-table";

export const metadata: Metadata = { title: "إدارة المستخدمين" };

export default async function AdminUsersPage() {
  const me = await requireAdminPage();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("*").order("created_at", { ascending: false });
  const users = (data as Profile[]) ?? [];
  const pending = users.filter((u) => u.status === "pending").length;

  return (
    <>
      <PageHeader
        title="إدارة المستخدمين"
        description={pending ? `${pending} حساب بانتظار الموافقة` : "كل الحسابات مراجَعة ✅"}
      >
        <InviteUserButton />
      </PageHeader>
      <UsersTable users={users} meId={me.id} />
    </>
  );
}
