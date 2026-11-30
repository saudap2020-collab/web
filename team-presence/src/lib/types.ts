export type UserRole = "admin" | "employee";
export type AccountStatus = "pending" | "active" | "disabled";
export type PresenceStatus = "available" | "in_meeting" | "dnd" | "brb" | "away" | "offline";
export type SessionEndReason = "manual" | "auto_closed" | "admin_edit";

export interface Profile {
  id: string;
  full_name: string;
  email: string | null;
  role: UserRole;
  status: AccountStatus;
  avatar_url: string | null;
  last_seen_at: string | null;
  created_at: string;
}

export interface TeamMember {
  id: string;
  full_name: string;
  avatar_url: string | null;
  role: UserRole;
  last_seen_at: string | null;
}

export interface WorkSession {
  id: string;
  user_id: string;
  started_at: string;
  ended_at: string | null;
  last_heartbeat: string;
  ended_reason: SessionEndReason | null;
  edited_by: string | null;
  edited_at: string | null;
}

export interface StatusPeriod {
  id: string;
  session_id: string;
  user_id: string;
  status: PresenceStatus;
  started_at: string;
  ended_at: string | null;
}
