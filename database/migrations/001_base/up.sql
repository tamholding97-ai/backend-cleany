-- The base: admins (dashboard), app users (members), sign-in for both, notifications, uploads, error
-- logs, the audit log, legal pages, feedback, app versions, settings (maintenance mode included) and
-- background jobs. A new project adds its own tables in 002_… onwards.
--
-- Conventions: UUID ids; created_at / updated_at (kept by set_updated_at); nothing important is deleted
-- (a status or deleted_at instead); bilingual texts as *_en / *_ar; open-ended "type" columns use a
-- format check rather than a fixed list, so projects can add their own without a migration.

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------- admins, roles, permissions

CREATE TABLE roles (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key             TEXT NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name_en         TEXT NOT NULL,
  name_ar         TEXT NOT NULL,
  description_en  TEXT NOT NULL DEFAULT '',
  description_ar  TEXT NOT NULL DEFAULT '',
  sort_order      INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'deleted')),
  updated_by      UUID,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER roles_set_updated_at BEFORE UPDATE ON roles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Admins (dashboard users). Invited ones set their password from the email link.
CREATE TABLE users (
  id                            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                          TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  email                         TEXT NOT NULL,
  password_hash                 TEXT,
  status                        TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('active', 'invited', 'suspended')),
  role_id                       UUID REFERENCES roles(id) ON DELETE RESTRICT,
  last_login_at                 TIMESTAMPTZ,
  password_changed_at           TIMESTAMPTZ,
  -- Two-step verification (an authenticator app); the secret is encrypted
  two_factor_enabled            BOOLEAN NOT NULL DEFAULT false,
  two_factor_secret             TEXT,
  two_factor_last_step          BIGINT,
  two_factor_failed_attempts    INTEGER NOT NULL DEFAULT 0,
  two_factor_locked_until       TIMESTAMPTZ,
  two_factor_changed_at         TIMESTAMPTZ,
  created_at                    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));
CREATE INDEX idx_users_role_id ON users (role_id);
CREATE INDEX idx_users_status ON users (status);
CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE roles ADD CONSTRAINT roles_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL;

-- One-time backup codes for an admin's two-step verification (hashed)
CREATE TABLE user_two_factor_backup_codes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash   TEXT NOT NULL,
  used_at     TIMESTAMPTZ,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_user_two_factor_backup_codes_user ON user_two_factor_backup_codes (user_id) WHERE used_at IS NULL AND revoked_at IS NULL;

CREATE TABLE permissions (
  key         TEXT PRIMARY KEY CHECK (key ~ '^[a-zA-Z]+\.[a-zA-Z]+$'),
  group_key   TEXT NOT NULL,
  name_en     TEXT NOT NULL,
  name_ar     TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE role_permissions (
  role_id         UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_key  TEXT NOT NULL REFERENCES permissions(key) ON UPDATE CASCADE ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_key)
);
CREATE INDEX idx_role_permissions_permission ON role_permissions (permission_key);

-- Password reset and invitation links for admins (hashed tokens, single use)
CREATE TABLE admin_password_resets (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id),
  token_hash      TEXT NOT NULL UNIQUE,
  purpose         TEXT NOT NULL DEFAULT 'reset' CHECK (purpose IN ('reset', 'invite')),
  sent_by         UUID REFERENCES users(id),
  requested_ip    TEXT,
  expires_at      TIMESTAMPTZ NOT NULL,
  used_at         TIMESTAMPTZ,
  invalidated_at  TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_admin_password_resets_user ON admin_password_resets (user_id, created_at DESC);

-- ---------------------------------------------------------------- settings (one row)

CREATE TABLE settings (
  id                        SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  organization_name         TEXT NOT NULL,
  support_email             TEXT NOT NULL,
  default_locale            TEXT NOT NULL DEFAULT 'en' CHECK (default_locale IN ('en', 'ar')),
  session_timeout_minutes   INTEGER NOT NULL DEFAULT 480 CHECK (session_timeout_minutes BETWEEN 15 AND 1440),
  -- Every admin must turn on two-step verification (they're asked to at their next sign-in)
  require_admin_two_factor  BOOLEAN NOT NULL DEFAULT false,
  -- Maintenance mode (super admin): the mobile API answers MAINTENANCE with this message; the
  -- dashboard keeps working
  maintenance_enabled       BOOLEAN NOT NULL DEFAULT false,
  maintenance_message_en    TEXT CHECK (char_length(maintenance_message_en) <= 300),
  maintenance_message_ar    TEXT CHECK (char_length(maintenance_message_ar) <= 300),
  maintenance_until         TIMESTAMPTZ,
  maintenance_changed_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  maintenance_changed_at    TIMESTAMPTZ,
  updated_by                UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER settings_set_updated_at BEFORE UPDATE ON settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- app users (members)

CREATE TABLE members (
  id                               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                             TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  email                            TEXT CHECK (email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  phone                            TEXT CHECK (phone IS NULL OR (phone ~ '^\+?[0-9 ()-]+$' AND regexp_replace(phone, '[^0-9+]', '', 'g') ~ '^\+?[0-9]{7,15}$')),
  status                           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deactivated', 'deleted')),
  -- mobile_app: signed up in the app · admin: added from the dashboard
  source                           TEXT NOT NULL DEFAULT 'mobile_app' CHECK (source IN ('mobile_app', 'admin')),
  password_hash                    TEXT,
  must_change_password             BOOLEAN NOT NULL DEFAULT false,
  password_changed_at              TIMESTAMPTZ,
  google_sub                       TEXT,
  apple_sub                        TEXT,
  email_verified_at                TIMESTAMPTZ,
  phone_verified_at                TIMESTAMPTZ,
  last_login_at                    TIMESTAMPTZ,
  last_active_at                   TIMESTAMPTZ,
  app_time_seconds                 BIGINT NOT NULL DEFAULT 0 CHECK (app_time_seconds >= 0),
  status_changed_at                TIMESTAMPTZ,
  status_changed_by                UUID REFERENCES users(id) ON DELETE SET NULL,
  -- The member deleted their account from the app
  closed_by_member_at              TIMESTAMPTZ,
  close_reason                     TEXT CHECK (char_length(close_reason) <= 500),
  -- Two-step verification (optional for app users)
  two_factor_enabled               BOOLEAN NOT NULL DEFAULT false,
  two_factor_secret                TEXT,
  two_factor_last_step             BIGINT,
  two_factor_failed_attempts       INTEGER NOT NULL DEFAULT 0,
  two_factor_failed_since          TIMESTAMPTZ,
  two_factor_locked_until          TIMESTAMPTZ,
  two_factor_challenge_hash        TEXT,
  two_factor_challenge_expires_at  TIMESTAMPTZ,
  two_factor_challenge_context     JSONB,
  two_factor_changed_at            TIMESTAMPTZ,
  two_factor_changed_by            UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at                       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT members_email_or_phone CHECK (COALESCE(email, '') <> '' OR COALESCE(phone, '') <> '')
);
CREATE UNIQUE INDEX members_email_unique ON members (lower(email)) WHERE status <> 'deleted';
CREATE UNIQUE INDEX members_phone_unique ON members (regexp_replace(phone, '[^0-9+]', '', 'g')) WHERE phone IS NOT NULL AND phone <> '' AND status <> 'deleted';
CREATE UNIQUE INDEX members_google_sub_unique ON members (google_sub) WHERE google_sub IS NOT NULL AND status <> 'deleted';
CREATE UNIQUE INDEX members_apple_sub_unique ON members (apple_sub) WHERE apple_sub IS NOT NULL AND status <> 'deleted';
CREATE UNIQUE INDEX members_two_factor_challenge ON members (two_factor_challenge_hash) WHERE two_factor_challenge_hash IS NOT NULL;
CREATE INDEX idx_members_status ON members (status);
CREATE INDEX idx_members_created_at ON members (created_at);
CREATE INDEX idx_members_last_active ON members (last_active_at DESC NULLS LAST);
CREATE TRIGGER members_set_updated_at BEFORE UPDATE ON members FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Refresh-token sessions: one family per sign-in, a new row on every refresh (rotation)
CREATE TABLE member_sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id       UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  family_id       UUID NOT NULL,
  token_hash      TEXT NOT NULL UNIQUE,
  device_id       TEXT,
  device_name     TEXT,
  expires_at      TIMESTAMPTZ NOT NULL,
  last_used_at    TIMESTAMPTZ,
  revoked_at      TIMESTAMPTZ,
  revoked_reason  TEXT CHECK (revoked_reason IN ('rotated', 'logout', 'password_changed', 'reuse_detected', 'account_blocked', 'account_closed')),
  replaced_by     UUID REFERENCES member_sessions(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_member_sessions_member ON member_sessions (member_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_member_sessions_family ON member_sessions (family_id);

-- Every sign-in attempt (successful or not), with where it came from
CREATE TABLE member_sign_ins (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id          UUID REFERENCES members(id) ON DELETE SET NULL,
  email_attempted    TEXT,
  phone_attempted    TEXT,
  method             TEXT NOT NULL CHECK (method IN ('password', 'google', 'apple', 'register', 'otp')),
  success            BOOLEAN NOT NULL,
  failure_code       TEXT,
  session_family_id  UUID,
  device_id          TEXT,
  platform           TEXT,
  device_model       TEXT,
  os_version         TEXT,
  app_version        TEXT,
  locale             TEXT,
  ip                 TEXT,
  user_agent         TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_member_sign_ins_member ON member_sign_ins (member_id, created_at DESC);
CREATE INDEX idx_member_sign_ins_time ON member_sign_ins (created_at DESC);

-- The app's installs, for push notifications (FCM)
CREATE TABLE member_devices (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id             UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  device_id             TEXT NOT NULL CHECK (char_length(device_id) BETWEEN 1 AND 200),
  platform              TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
  os_version            TEXT,
  app_version           TEXT,
  locale                TEXT CHECK (locale IN ('en', 'ar')),
  fcm_token             TEXT,
  fcm_token_updated_at  TIMESTAMPTZ,
  is_active             BOOLEAN NOT NULL DEFAULT true,
  inactive_reason       TEXT CHECK (inactive_reason IN ('logout', 'signed_out', 'token_moved', 'token_invalid', 'account_closed')),
  inactive_at           TIMESTAMPTZ,
  last_seen_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, device_id)
);
CREATE UNIQUE INDEX member_devices_fcm_token_active ON member_devices (fcm_token) WHERE is_active AND fcm_token IS NOT NULL;
CREATE INDEX idx_member_devices_member_active ON member_devices (member_id) WHERE is_active;
CREATE INDEX idx_member_devices_seen ON member_devices (last_seen_at DESC);
CREATE TRIGGER member_devices_set_updated_at BEFORE UPDATE ON member_devices FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One-time codes by email or SMS (sign-up, sign-in, reset, changing the email or phone)
CREATE TABLE member_otps (
  id             UUID PRIMARY KEY,
  purpose        TEXT NOT NULL CHECK (purpose IN ('register', 'login', 'reset_password', 'change_phone', 'change_email')),
  channel        TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  destination    TEXT NOT NULL,
  member_id      UUID REFERENCES members(id),
  payload        JSONB NOT NULL DEFAULT '{}',
  code_hash      TEXT,
  attempts       INTEGER NOT NULL DEFAULT 0,
  requested_ip   TEXT,
  expires_at     TIMESTAMPTZ NOT NULL,
  checked_at     TIMESTAMPTZ,
  verified_at    TIMESTAMPTZ,
  superseded_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_member_otps_destination ON member_otps (purpose, destination, created_at DESC);
CREATE INDEX idx_member_otps_member ON member_otps (member_id) WHERE member_id IS NOT NULL;

CREATE TABLE member_password_resets (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id      UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  code_hash      TEXT NOT NULL,
  attempts       INTEGER NOT NULL DEFAULT 0,
  expires_at     TIMESTAMPTZ NOT NULL,
  used_at        TIMESTAMPTZ,
  superseded_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_member_password_resets_member ON member_password_resets (member_id, created_at DESC);

CREATE TABLE member_two_factor_backup_codes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id   UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  code_hash   TEXT NOT NULL,
  used_at     TIMESTAMPTZ,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_member_two_factor_backup_codes_member ON member_two_factor_backup_codes (member_id) WHERE used_at IS NULL AND revoked_at IS NULL;

-- Time spent in the app: one row per app session (the app reports it as it goes)
CREATE TABLE member_app_sessions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id          UUID NOT NULL REFERENCES members(id),
  client_session_id  TEXT NOT NULL CHECK (char_length(client_session_id) BETWEEN 8 AND 100),
  device_id          TEXT,
  platform           TEXT CHECK (platform IN ('android', 'ios', 'web')),
  app_version        TEXT,
  started_at         TIMESTAMPTZ NOT NULL,
  duration_seconds   INTEGER NOT NULL CHECK (duration_seconds BETWEEN 0 AND 86400),
  last_reported_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, client_session_id)
);
CREATE INDEX idx_member_app_sessions_member ON member_app_sessions (member_id, started_at DESC);

-- Which screens the app opened (projects add their own kinds of events)
CREATE TABLE member_usage_events (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  member_id    UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_]{1,39}$'),
  screen       TEXT CHECK (screen ~ '^[a-z0-9][a-z0-9_.-]{0,49}$'),
  target_id    UUID,
  detail       TEXT CHECK (char_length(detail) <= 200),
  platform     TEXT,
  app_version  TEXT,
  occurred_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_member_usage_time ON member_usage_events (occurred_at, member_id);
CREATE INDEX idx_member_usage_member ON member_usage_events (member_id, occurred_at DESC);
CREATE INDEX idx_member_usage_kind ON member_usage_events (kind, occurred_at DESC);

-- ---------------------------------------------------------------- notifications

-- The kinds of notification a member can turn on or off in the app
CREATE TABLE notification_types (
  key                  TEXT PRIMARY KEY CHECK (key ~ '^[a-z_]{2,40}$'),
  name_en              TEXT NOT NULL CHECK (char_length(name_en) BETWEEN 1 AND 60),
  name_ar              TEXT NOT NULL CHECK (char_length(name_ar) BETWEEN 1 AND 60),
  description_en       TEXT NOT NULL DEFAULT '' CHECK (char_length(description_en) <= 200),
  description_ar       TEXT NOT NULL DEFAULT '' CHECK (char_length(description_ar) <= 200),
  is_active            BOOLEAN NOT NULL DEFAULT true,
  member_can_turn_off  BOOLEAN NOT NULL DEFAULT true,
  default_on           BOOLEAN NOT NULL DEFAULT true,
  sort_order           INTEGER NOT NULL DEFAULT 0,
  updated_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE member_notification_settings (
  member_id   UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  type_key    TEXT NOT NULL REFERENCES notification_types(key) ON UPDATE CASCADE ON DELETE CASCADE,
  enabled     BOOLEAN NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, type_key)
);

-- A notification sent from the dashboard to many members at once
CREATE TABLE notification_broadcasts (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type_key            TEXT NOT NULL DEFAULT 'announcements' REFERENCES notification_types(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  title_en            TEXT NOT NULL CHECK (char_length(title_en) BETWEEN 1 AND 100),
  title_ar            TEXT NOT NULL CHECK (char_length(title_ar) BETWEEN 1 AND 100),
  body_en             TEXT NOT NULL CHECK (char_length(body_en) BETWEEN 1 AND 1000),
  body_ar             TEXT NOT NULL CHECK (char_length(body_ar) BETWEEN 1 AND 1000),
  -- all · member (one) · segment (a group the project defines, e.g. "inactive")
  audience            TEXT NOT NULL CHECK (audience IN ('all', 'member', 'segment')),
  audience_member_id  UUID REFERENCES members(id) ON DELETE RESTRICT,
  audience_segment    TEXT CHECK (audience_segment ~ '^[a-zA-Z_]{2,40}$'),
  recipients          INTEGER NOT NULL DEFAULT 0,
  pushed              INTEGER NOT NULL DEFAULT 0,
  push_failed         INTEGER NOT NULL DEFAULT 0,
  no_device           INTEGER NOT NULL DEFAULT 0,
  skipped             INTEGER NOT NULL DEFAULT 0,
  status              TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'done')),
  sent_by             UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at         TIMESTAMPTZ,
  CHECK ((audience = 'member') = (audience_member_id IS NOT NULL)),
  CHECK ((audience = 'segment') = (audience_segment IS NOT NULL))
);
CREATE INDEX idx_notification_broadcasts_created ON notification_broadcasts (created_at DESC);

-- A member's inbox: every notification, with how its push and email copy went
CREATE TABLE notifications (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id      UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  kind           TEXT NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_]{1,39}$'),
  title_en       TEXT NOT NULL,
  title_ar       TEXT NOT NULL,
  body_en        TEXT NOT NULL,
  body_ar        TEXT NOT NULL,
  data           JSONB NOT NULL DEFAULT '{}',
  broadcast_id   UUID REFERENCES notification_broadcasts(id) ON DELETE RESTRICT,
  dedupe_key     TEXT,
  push_status    TEXT NOT NULL DEFAULT 'pending' CHECK (push_status IN ('pending', 'sent', 'partial', 'failed', 'no_device', 'not_configured')),
  push_sent      INTEGER NOT NULL DEFAULT 0,
  push_failed    INTEGER NOT NULL DEFAULT 0,
  push_attempts  INTEGER NOT NULL DEFAULT 0,
  email_status   TEXT CHECK (email_status IN ('sent', 'failed', 'no_email', 'not_configured', 'skipped')),
  emailed_at     TIMESTAMPTZ,
  read_at        TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, dedupe_key)
);
CREATE INDEX idx_notifications_member ON notifications (member_id, created_at DESC);
CREATE INDEX idx_notifications_unread ON notifications (member_id) WHERE read_at IS NULL;
CREATE INDEX idx_notifications_broadcast ON notifications (broadcast_id) WHERE broadcast_id IS NOT NULL;
CREATE INDEX idx_notifications_push_retry ON notifications (created_at) WHERE push_status IN ('pending', 'failed');

-- ---------------------------------------------------------------- uploads

-- Pictures and files, for any owner (owner_type + owner_id), resized copies in `variants`
CREATE TABLE attachments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type     TEXT NOT NULL CHECK (owner_type ~ '^[a-z][a-z0-9_]{1,39}$'),
  owner_id       UUID NOT NULL,
  -- cover, logo, photo, gallery… ("single" purposes keep one active file per owner)
  purpose        TEXT NOT NULL CHECK (purpose ~ '^[a-z][a-z0-9_]{1,39}$'),
  original_name  TEXT NOT NULL DEFAULT '' CHECK (char_length(original_name) <= 255),
  mime_type      TEXT NOT NULL,
  size_bytes     INTEGER NOT NULL CHECK (size_bytes > 0),
  width          INTEGER,
  height         INTEGER,
  storage        TEXT NOT NULL DEFAULT 'local' CHECK (storage IN ('local', 's3', 'private_local')),
  storage_key    TEXT NOT NULL,
  variants       JSONB NOT NULL DEFAULT '{}',
  sort_order     INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  removed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  removed_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_attachments_owner ON attachments (owner_type, owner_id, purpose, sort_order) WHERE status = 'active';
CREATE UNIQUE INDEX uq_attachments_single ON attachments (owner_type, owner_id, purpose) WHERE status = 'active' AND purpose IN ('cover', 'logo', 'photo', 'avatar');

-- ---------------------------------------------------------------- error logs, audit log, jobs

-- API errors, app crashes and slow requests, from both APIs and the app
CREATE TABLE api_error_logs (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  source         TEXT NOT NULL CHECK (source IN ('mobile_api', 'dashboard_api', 'mobile_app')),
  category       TEXT NOT NULL CHECK (category IN ('validation', 'business', 'not_found', 'auth', 'rate_limit', 'outdated_app', 'database',
                                                    'external_service', 'code_bug', 'client_crash', 'client_error', 'slow_request')),
  severity       TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'error', 'critical')),
  code           TEXT NOT NULL,
  message        TEXT,
  detail         TEXT,
  stack          TEXT,
  http_method    TEXT,
  path           TEXT,
  query          TEXT,
  status_code    INTEGER,
  duration_ms    INTEGER,
  api_version    TEXT,
  member_id      UUID REFERENCES members(id) ON DELETE SET NULL,
  admin_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
  device_id      TEXT,
  platform       TEXT,
  app_version    TEXT,
  os_version     TEXT,
  device_model   TEXT,
  locale         TEXT,
  ip             TEXT,
  user_agent     TEXT,
  context        JSONB NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_api_error_logs_time ON api_error_logs (occurred_at DESC);
CREATE INDEX idx_api_error_logs_code ON api_error_logs (code, occurred_at DESC);
CREATE INDEX idx_api_error_logs_category ON api_error_logs (category, occurred_at DESC);
CREATE INDEX idx_api_error_logs_severity ON api_error_logs (severity, occurred_at DESC);
CREATE INDEX idx_api_error_logs_source ON api_error_logs (source, occurred_at DESC);
CREATE INDEX idx_api_error_logs_member ON api_error_logs (member_id) WHERE member_id IS NOT NULL;
CREATE INDEX idx_api_error_logs_app_version ON api_error_logs (platform, app_version) WHERE app_version IS NOT NULL;

-- Who changed what in the dashboard, and when (written by the Dashboard API; never edited)
CREATE TABLE audit_log (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  -- e.g. member.suspend, role.update, settings.update, app_versions.update
  action       TEXT NOT NULL CHECK (action ~ '^[a-z][a-zA-Z0-9_]*\.[a-zA-Z0-9_.]+$'),
  entity_type  TEXT,
  entity_id    TEXT,
  -- What it was about, in words (a name, an email…), kept even if the thing is renamed later
  summary      TEXT CHECK (char_length(summary) <= 300),
  -- { field: [before, after] } for edits
  changes      JSONB,
  ip           TEXT,
  user_agent   TEXT
);
CREATE INDEX idx_audit_log_at ON audit_log (at DESC);
CREATE INDEX idx_audit_log_user ON audit_log (user_id, at DESC);
CREATE INDEX idx_audit_log_entity ON audit_log (entity_type, entity_id, at DESC);
CREATE INDEX idx_audit_log_action ON audit_log (action, at DESC);

-- Background jobs: each run (scheduled or started by hand), its result or error
CREATE TABLE job_runs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job          TEXT NOT NULL CHECK (job ~ '^[a-z][a-z0-9-]{1,59}$'),
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ,
  status       TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'succeeded', 'failed')),
  result       JSONB,
  error        TEXT,
  trigger      TEXT NOT NULL DEFAULT 'schedule' CHECK (trigger IN ('schedule', 'manual'))
);
CREATE INDEX idx_job_runs_job ON job_runs (job, started_at DESC);

-- ---------------------------------------------------------------- app content

-- Terms and Privacy: every published version is kept; the app shows the latest
CREATE TABLE legal_documents (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind          TEXT NOT NULL CHECK (kind IN ('terms', 'privacy')),
  version       INTEGER NOT NULL CHECK (version >= 1),
  title_en      TEXT NOT NULL CHECK (char_length(title_en) BETWEEN 1 AND 120),
  title_ar      TEXT NOT NULL CHECK (char_length(title_ar) BETWEEN 1 AND 120),
  body_en       TEXT NOT NULL CHECK (char_length(body_en) BETWEEN 1 AND 100000),
  body_ar       TEXT NOT NULL CHECK (char_length(body_ar) BETWEEN 1 AND 100000),
  -- true: members who accepted an older version are asked to accept this one
  requires_acceptance  BOOLEAN NOT NULL DEFAULT true,
  published_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  published_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, version)
);

-- Which version of each a member accepted, and from where
CREATE TABLE legal_acceptances (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id    UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('terms', 'privacy')),
  version      INTEGER NOT NULL,
  accepted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  platform     TEXT,
  app_version  TEXT,
  ip           TEXT,
  UNIQUE (member_id, kind, version)
);
CREATE INDEX idx_legal_acceptances_member ON legal_acceptances (member_id, kind, version DESC);

-- Help & Support: questions and answers, and the Contact Support screen
CREATE TABLE help_articles (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_en  TEXT NOT NULL CHECK (char_length(btrim(question_en)) BETWEEN 1 AND 200),
  question_ar  TEXT NOT NULL CHECK (char_length(btrim(question_ar)) BETWEEN 1 AND 200),
  answer_en    TEXT NOT NULL CHECK (char_length(btrim(answer_en)) BETWEEN 1 AND 4000),
  answer_ar    TEXT NOT NULL CHECK (char_length(btrim(answer_ar)) BETWEEN 1 AND 4000),
  sort_order   INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  deleted_at   TIMESTAMPTZ,
  deleted_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_help_articles_order ON help_articles (sort_order, created_at) WHERE deleted_at IS NULL;
CREATE TRIGGER help_articles_set_updated_at BEFORE UPDATE ON help_articles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE support_contact (
  id          INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  email       TEXT NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  title_en    TEXT NOT NULL CHECK (char_length(title_en) <= 100),
  title_ar    TEXT NOT NULL CHECK (char_length(title_ar) <= 100),
  text_en     TEXT NOT NULL CHECK (char_length(text_en) <= 500),
  text_ar     TEXT NOT NULL CHECK (char_length(text_ar) <= 500),
  tips_en     TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(tips_en) <= 10),
  tips_ar     TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(tips_ar) <= 10),
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One-way feedback from the app (an issue, an improvement idea, general feedback)
CREATE TABLE app_feedback (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id     UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  type          TEXT NOT NULL CHECK (type IN ('issue', 'improvement', 'general')),
  message       TEXT NOT NULL CHECK (char_length(trim(message)) BETWEEN 10 AND 1000),
  platform      TEXT,
  app_version   TEXT,
  device_id     TEXT,
  device_model  TEXT,
  locale        TEXT,
  reviewed_at   TIMESTAMPTZ,
  reviewed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_app_feedback_created ON app_feedback (created_at DESC);
CREATE INDEX idx_app_feedback_new ON app_feedback (created_at DESC) WHERE reviewed_at IS NULL;
CREATE INDEX idx_app_feedback_member ON app_feedback (member_id, created_at DESC);

-- App versions per platform (Super Admin -> App versions); until saved once, the Mobile API's
-- server settings apply
CREATE TABLE app_versions (
  platform        TEXT PRIMARY KEY CHECK (platform IN ('android', 'ios')),
  min_version     TEXT CHECK (min_version ~ '^\d{1,4}(\.\d{1,4}){0,3}$'),
  latest_version  TEXT CHECK (latest_version ~ '^\d{1,4}(\.\d{1,4}){0,3}$'),
  store_url       TEXT CHECK (store_url ~ '^https://'),
  message_en      TEXT CHECK (char_length(message_en) <= 300),
  message_ar      TEXT CHECK (char_length(message_ar) <= 300),
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ
);
INSERT INTO app_versions (platform) VALUES ('android'), ('ios');

CREATE TABLE app_version_changes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform        TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
  min_version     TEXT,
  latest_version  TEXT,
  store_url       TEXT,
  message_en      TEXT,
  message_ar      TEXT,
  changed_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_app_version_changes_platform ON app_version_changes (platform, changed_at DESC);
