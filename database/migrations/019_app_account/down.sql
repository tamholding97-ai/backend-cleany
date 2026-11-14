ALTER TABLE service_areas DROP COLUMN IF EXISTS boundary, DROP COLUMN IF EXISTS zones;
UPDATE member_sessions SET revoked_reason = 'logout' WHERE revoked_reason = 'signed_out';
ALTER TABLE member_sessions DROP CONSTRAINT IF EXISTS member_sessions_revoked_reason_check;
ALTER TABLE member_sessions ADD CONSTRAINT member_sessions_revoked_reason_check
  CHECK (revoked_reason IN ('rotated', 'logout', 'password_changed', 'reuse_detected', 'account_blocked', 'account_closed'));
ALTER TABLE member_sessions DROP COLUMN IF EXISTS last_seen_at, DROP COLUMN IF EXISTS device_model, DROP COLUMN IF EXISTS app_version, DROP COLUMN IF EXISTS platform;
