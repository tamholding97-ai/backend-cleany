import type { MEMBER_SOURCES, MEMBER_STATUSES } from "@/config/constants";

export interface MemberRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  status: (typeof MEMBER_STATUSES)[number];
  source: (typeof MEMBER_SOURCES)[number];
  must_change_password: boolean;
  two_factor_enabled: boolean;
  google: boolean;
  apple: boolean;
  email_verified_at: Date | null;
  phone_verified_at: Date | null;
  last_login_at: Date | null;
  last_active_at: Date | null;
  app_time_seconds: string;
  status_changed_at: Date | null;
  status_changed_by: string | null;
  status_changed_by_name: string | null;
  closed_by_member_at: Date | null;
  close_reason: string | null;
  created_at: Date;
}
