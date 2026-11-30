import type { Metadata } from "next";
import { requireActiveUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { TeamMember } from "@/lib/types";
import { TeamBoard } from "./team-board";

export const metadata: Metadata = { title: "لوحة الفريق" };

export default async function DashboardPage() {
  const me = await requireActiveUser();
  const supabase = await createClient();
  const { data } = await supabase.from("team_directory").select("*").order("full_name");
  return <TeamBoard members={(data as TeamMember[]) ?? []} meId={me.id} />;
}
