-- Team members sign in to the Team app (decided 11 November 2026): an employee ID (E1001…, given by Cleany, unique
-- across companies) and a password the company's owner or manager sets. They see their own schedule and jobs, and
-- run the job steps. Their sign-ins are their own sessions, apart from the company logins'.
CREATE SEQUENCE staff_login_seq START 1001;

ALTER TABLE company_staff
  ADD COLUMN login_id       TEXT UNIQUE CHECK (login_id ~ '^E[0-9]{4,9}$'),
  ADD COLUMN login_enabled  BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN password_hash  TEXT,
  ADD COLUMN failed_logins  INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN locked_until   TIMESTAMPTZ,
  ADD COLUMN last_login_at  TIMESTAMPTZ,
  ADD COLUMN last_active_at TIMESTAMPTZ,
  ADD COLUMN lang           TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ar'));

CREATE TABLE staff_sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id        UUID NOT NULL REFERENCES company_staff(id) ON DELETE CASCADE,
  family_id       UUID NOT NULL,
  token_hash      TEXT NOT NULL UNIQUE,
  device_id       TEXT,
  expires_at      TIMESTAMPTZ NOT NULL,
  last_used_at    TIMESTAMPTZ,
  revoked_at      TIMESTAMPTZ,
  revoked_reason  TEXT CHECK (revoked_reason IN ('rotated', 'logout', 'password_changed', 'reuse_detected', 'login_disabled', 'account_blocked')),
  replaced_by     UUID REFERENCES staff_sessions(id),
  ip              TEXT,
  user_agent      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_staff_sessions_staff ON staff_sessions (staff_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_staff_sessions_family ON staff_sessions (family_id);

-- A team member runs the job steps and collects the payment
ALTER TABLE booking_events DROP CONSTRAINT booking_events_actor_type_check;
ALTER TABLE booking_events ADD CONSTRAINT booking_events_actor_type_check CHECK (actor_type IN ('customer', 'company_user', 'staff', 'admin', 'system'));
ALTER TABLE booking_payments DROP CONSTRAINT booking_payments_recorded_by_type_check;
ALTER TABLE booking_payments ADD CONSTRAINT booking_payments_recorded_by_type_check CHECK (recorded_by_type IN ('customer', 'company_user', 'staff', 'admin', 'system'));
