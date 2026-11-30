import { AppHeader } from "@/components/app-header";
import { PresenceProvider } from "@/components/providers/presence-provider";
import { WorkSessionProvider } from "@/components/providers/work-session-provider";
import { requireActiveUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { WorkSession } from "@/lib/types";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireActiveUser();
  const supabase = await createClient();
  const { data: open } = await supabase
    .from("work_sessions")
    .select("*")
    .eq("user_id", me.id)
    .is("ended_at", null)
    .maybeSingle();

  return (
    <PresenceProvider userId={me.id}>
      <WorkSessionProvider initialSession={(open as WorkSession | null) ?? null}>
        <AppHeader me={{ id: me.id, full_name: me.full_name, avatar_url: me.avatar_url, role: me.role }} />
        <main className="mx-auto w-full max-w-7xl px-4 py-6">{children}</main>
      </WorkSessionProvider>
    </PresenceProvider>
  );
}
